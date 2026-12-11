
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");

const { createClient } =
  require("@supabase/supabase-js");

const app = express();

app.use(helmet());

app.use(cors({
  origin: (process.env.FRONTEND_URL || "")
    .split(",")
    .map(url => url.trim())
    .filter(Boolean)
}));

app.use(express.json({ limit: "100kb" }));

const PORT = process.env.PORT || 5000;

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

const adminDB = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  }
);

// AUTHENTICATION MIDDLEWARE

async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || "";

    const token = header.startsWith("Bearer ")
      ? header.slice(7)
      : null;

    if (!token) {
      return res.status(401).json({
        error: "Authentication required"
      });
    }

    const { data, error } =
      await supabase.auth.getUser(token);

    if (error || !data.user) {
      return res.status(401).json({
        error: "Invalid or expired login"
      });
    }

    req.user = data.user;
    next();

  } catch (error) {
    res.status(401).json({
      error: "Authentication failed"
    });
  }
}

// ADMIN AUTHORIZATION

async function adminOnly(req, res, next) {
  try {
    const { data, error } = await adminDB
      .from("profiles")
      .select("role")
      .eq("id", req.user.id)
      .single();

    if (error || data.role !== "admin") {
      return res.status(403).json({
        error: "Administrator access required"
      });
    }

    next();

  } catch (error) {
    res.status(500).json({
      error: "Could not verify administrator"
    });
  }
}

// HEALTH CHECK

app.get("/", (req, res) => {
  res.json({
    message: "CampusPerks API is running",
    status: "online"
  });
});

// GET AVAILABLE DEALS

app.get("/api/offers", async (req, res) => {
  try {
    let query = adminDB
      .from("offers")
      .select("*")
      .eq("active", true)
      .order("created_at", { ascending: false });

    if (req.query.q) {
      const search = String(req.query.q)
        .replace(/[,%()]/g, " ")
        .trim()
        .slice(0, 80);

      if (search) {
        query = query.or(
          `title.ilike.%${search}%,merchant.ilike.%${search}%,category.ilike.%${search}%`
        );
      }
    }

    const { data, error } = await query;

    if (error) throw error;

    res.json(data);

  } catch (error) {
    res.status(500).json({
      error: "Unable to retrieve offers"
    });
  }
});

// GET CURRENT STUDENT PROFILE

app.get(
  "/api/me",
  authenticate,
  async (req, res) => {
    try {
      const { data: profile, error } = await adminDB
        .from("profiles")
        .select("id,full_name,role,verified")
        .eq("id", req.user.id)
        .single();

      if (error) throw error;

      const { data: verification } = await adminDB
        .from("verification_requests")
        .select("status,institution")
        .eq("user_id", req.user.id)
        .maybeSingle();

      res.json({
        profile,
        verification
      });

    } catch (error) {
      res.status(500).json({
        error: "Could not retrieve profile"
      });
    }
  }
);

// SUBMIT STUDENT VERIFICATION

app.post(
  "/api/verification",
  authenticate,
  async (req, res) => {
    try {
      const {
        institution,
        studentNumber,
        studentEmail
      } = req.body;

      if (
        !institution ||
        !studentNumber ||
        institution.length > 150 ||
        studentNumber.length > 80 ||
        (studentEmail && studentEmail.length > 254)
      ) {
        return res.status(400).json({
          error: "Please provide valid student information"
        });
      }

      const { data: profile } = await adminDB
        .from("profiles")
        .select("verified")
        .eq("id", req.user.id)
        .single();

      if (profile?.verified) {
        return res.status(400).json({
          error: "Your account is already verified"
        });
      }

      const { data: existing } = await adminDB
        .from("verification_requests")
        .select("status")
        .eq("user_id", req.user.id)
        .maybeSingle();

      if (existing?.status === "pending") {
        return res.status(409).json({
          error: "You already have a pending request"
        });
      }

      const { error } = await adminDB
        .from("verification_requests")
        .upsert({
          user_id: req.user.id,
          institution: institution.trim(),
          student_number: studentNumber.trim(),
          student_email: studentEmail?.trim() || null,
          status: "pending",
          reviewed_at: null
        }, {
          onConflict: "user_id"
        });

      if (error) throw error;

      res.status(201).json({
        message: "Verification submitted successfully"
      });

    } catch (error) {
      res.status(500).json({
        error: "Could not submit verification"
      });
    }
  }
);

// ADMIN: VIEW PENDING VERIFICATIONS

app.get(
  "/api/admin/verifications",
  authenticate,
  adminOnly,
  async (req, res) => {
    try {
      const { data, error } = await adminDB
        .from("verification_requests")
        .select(`
          id,
          user_id,
          institution,
          student_number,
          student_email,
          status,
          profiles (
            full_name
          )
        `)
        .eq("status", "pending")
        .order("created_at", { ascending: true });

      if (error) throw error;

      const requests = data.map(item => ({
        id: item.id,
        user_id: item.user_id,
        institution: item.institution,
        student_number: item.student_number,
        student_email: item.student_email,
        status: item.status,
        full_name: item.profiles?.full_name || "Student",
        user_email: "See account ID: " + item.user_id
      }));

      res.json(requests);

    } catch (error) {
      res.status(500).json({
        error: "Unable to retrieve verification requests"
      });
    }
  }
);

// ADMIN: APPROVE OR REJECT STUDENT

app.patch(
  "/api/admin/verifications/:id",
  authenticate,
  adminOnly,
  async (req, res) => {
    try {
      const { status } = req.body;

      if (!["approved", "rejected"].includes(status)) {
        return res.status(400).json({
          error: "Invalid verification status"
        });
      }

      const { data: request, error: findError } =
        await adminDB
          .from("verification_requests")
          .select("user_id")
          .eq("id", req.params.id)
          .eq("status", "pending")
          .single();

      if (findError || !request) {
        return res.status(404).json({
          error: "Pending request not found"
        });
      }

      const { error: updateError } = await adminDB
        .from("verification_requests")
        .update({
          status,
          reviewed_at: new Date().toISOString(),
          reviewed_by: req.user.id
        })
        .eq("id", req.params.id);

      if (updateError) throw updateError;

      const { error: profileError } = await adminDB
        .from("profiles")
        .update({
          verified: status === "approved"
        })
        .eq("id", request.user_id);

      if (profileError) throw profileError;

      res.json({
        message: `Student ${status} successfully`
      });

    } catch (error) {
      res.status(500).json({
        error: "Unable to update verification"
      });
    }
  }
);

// ADMIN: PUBLISH A DEAL

app.post(
  "/api/admin/offers",
  authenticate,
  adminOnly,
  async (req, res) => {
    try {
      const {
        title,
        merchant,
        description,
        category,
        discount_text,
        code,
        image_url
      } = req.body;

      if (
        !title || !merchant || !description ||
        !category || !discount_text
      ) {
        return res.status(400).json({
          error: "Complete all required fields"
        });
      }

      if (
        [title, merchant, description, category, discount_text]
          .some(value => typeof value !== "string" ||
            value.length > 1000)
      ) {
        return res.status(400).json({
          error: "Invalid offer details"
        });
      }

      if (image_url) {
        try {
          const url = new URL(image_url);

          if (!["https:", "http:"].includes(url.protocol)) {
            throw new Error("Invalid URL");
          }
        } catch {
          return res.status(400).json({
            error: "Invalid image URL"
          });
        }
      }

      const { data, error } = await adminDB
        .from("offers")
        .insert({
          title: title.trim(),
          merchant: merchant.trim(),
          description: description.trim(),
          category: category.trim(),
          discount_text: discount_text.trim(),
          code: code || null,
          image_url: image_url || null,
          active: true
        })
        .select()
        .single();

      if (error) throw error;

      res.status(201).json({
        message: "Offer published",
        offer: data
      });

    } catch (error) {
      res.status(500).json({
        error: "Could not publish offer"
      });
    }
  }
);

// START SERVER

app.listen(PORT, () => {
  console.log(`CampusPerks API running on port ${PORT}`);
});
        
