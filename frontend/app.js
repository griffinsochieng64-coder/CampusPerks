
import { createClient } from
  "https://esm.sh/@supabase/supabase-js@2";

const config = window.CAMPUSPERKS_CONFIG;

const supabase = createClient(
  config.SUPABASE_URL,
  config.SUPABASE_ANON_KEY
);

const API = config.API_URL.replace(/\/$/, "");

const message = (id, text) => {
  const element = document.getElementById(id);
  if (element) element.textContent = text;
};

async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

async function apiRequest(path, options = {}) {
  const session = await getSession();

  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(session
        ? { Authorization: `Bearer ${session.access_token}` }
        : {}),
      ...options.headers
    }
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || "Request failed");
  }

  return result;
}

// STUDENT REGISTRATION

const registerForm = document.getElementById("registerForm");

if (registerForm) {
  registerForm.addEventListener("submit", async event => {
    event.preventDefault();

    const fullName =
      document.getElementById("fullName").value.trim();

    const email =
      document.getElementById("registerEmail").value.trim();

    const password =
      document.getElementById("registerPassword").value;

    try {
      message("authMessage", "Creating your account...");

      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName
          }
        }
      });

      if (error) throw error;

      if (data.session) {
        window.location.href = "dashboard.html";
      } else {
        message(
          "authMessage",
          "Registration successful. Check your email to confirm your account, then log in."
        );
      }
    } catch (error) {
      message("authMessage", error.message);
    }
  });
}

// STUDENT LOGIN

const loginForm = document.getElementById("loginForm");

if (loginForm) {
  loginForm.addEventListener("submit", async event => {
    event.preventDefault();

    const email =
      document.getElementById("loginEmail").value.trim();

    const password =
      document.getElementById("loginPassword").value;

    try {
      message("authMessage", "Logging in...");

      const { error } = await supabase.auth.signInWithPassword({
        email,
        password
      });

      if (error) throw error;

      window.location.href = "dashboard.html";
    } catch (error) {
      message("authMessage", error.message);
    }
  });
}

// LOGOUT

const logoutButton =
  document.getElementById("logoutButton");

if (logoutButton) {
  logoutButton.addEventListener("click", async () => {
    await supabase.auth.signOut();
    window.location.href = "login.html";
  });
}

// STUDENT DASHBOARD

async function loadDashboard() {
  if (!document.getElementById("studentEmail")) return;

  try {
    const session = await getSession();

    if (!session) {
      window.location.href = "login.html";
      return;
    }

    const result = await apiRequest("/api/me");

    message("studentEmail", session.user.email);

    message(
      "verificationStatus",
      "Verification status: " +
      (result.profile.verified ? "Verified" :
        result.verification?.status || "Not submitted")
    );

    const form = document.getElementById("verificationForm");

    form.addEventListener("submit", async event => {
      event.preventDefault();

      try {
        const institution =
          document.getElementById("institution").value.trim();

        const studentNumber =
          document.getElementById("studentNumber").value.trim();

        const studentEmail =
          document.getElementById("studentEmailInput").value.trim();

        message(
          "verificationMessage",
          "Submitting verification..."
        );

        await apiRequest("/api/verification", {
          method: "POST",
          body: JSON.stringify({
            institution,
            studentNumber,
            studentEmail
          })
        });

        message(
          "verificationMessage",
          "Your verification request has been submitted."
        );

        await loadDashboard();

      } catch (error) {
        message("verificationMessage", error.message);
      }
    });

    await loadOffers();

  } catch (error) {
    message("verificationStatus", error.message);
  }
}

// LOAD STUDENT DEALS

async function loadOffers(search = "") {
  const grid = document.getElementById("offerGrid");

  if (!grid) return;

  try {
    const response = await fetch(
      `${API}/api/offers?q=${encodeURIComponent(search)}`
    );

    if (!response.ok) throw new Error("Could not load offers");

    const offers = await response.json();

    grid.replaceChildren();

    if (!offers.length) {
      grid.textContent = "No deals available yet.";
      return;
    }

    offers.forEach(offer => {
      const card = document.createElement("article");
      card.className = "offer-card";

      if (offer.image_url) {
        const image = document.createElement("img");
        image.src = offer.image_url;
        image.alt = offer.title;
        image.loading = "lazy";
        card.appendChild(image);
      }

      const title = document.createElement("h3");
      title.textContent = offer.title;

      const merchant = document.createElement("p");
      merchant.textContent = offer.merchant;

      const description = document.createElement("p");
      description.textContent = offer.description;

      const discount = document.createElement("strong");
      discount.textContent = offer.discount_text;

      const category = document.createElement("p");
      category.textContent = offer.category;

      card.append(title, merchant, description, discount, category);
      grid.appendChild(card);
    });

  } catch (error) {
    grid.textContent = error.message;
  }
}

// HOMEPAGE SEARCH

const searchInput =
  document.getElementById("searchOffers");

if (searchInput) {
  searchInput.addEventListener("input", event => {
    loadOffers(event.target.value);
  });
}

// ADMIN DASHBOARD

async function loadAdmin() {
  const container =
    document.getElementById("verificationRequests");

  if (!container) return;

  try {
    const requests = await apiRequest(
      "/api/admin/verifications"
    );

    container.replaceChildren();

    if (!requests.length) {
      container.textContent = "No pending requests.";
    }

    requests.forEach(request => {
      const card = document.createElement("div");
      card.className = "request-card";

      const details = document.createElement("p");
      details.textContent =
        `${request.full_name} | ${request.institution} | ` +
        `${request.student_number} | ${request.user_email}`;

      card.appendChild(details);

      ["approved", "rejected"].forEach(status => {
        const button = document.createElement("button");
        button.className = "btn";
        button.textContent = status === "approved"
          ? "Approve"
          : "Reject";

        button.addEventListener("click", async () => {
          try {
            await apiRequest(
              `/api/admin/verifications/${request.id}`,
              {
                method: "PATCH",
                body: JSON.stringify({ status })
              }
            );

            await loadAdmin();
          } catch (error) {
            message("adminMessage", error.message);
          }
        });

        card.appendChild(button);
      });

      container.appendChild(card);
    });

  } catch (error) {
    container.textContent = error.message;
  }
}

// CREATE A STUDENT DEAL

const offerForm = document.getElementById("offerForm");

if (offerForm) {
  offerForm.addEventListener("submit", async event => {
    event.preventDefault();

    try {
      await apiRequest("/api/admin/offers", {
        method: "POST",
        body: JSON.stringify({
          title: document.getElementById("offerTitle").value,
          merchant: document.getElementById("merchant").value,
          description:
            document.getElementById("offerDescription").value,
          category:
            document.getElementById("offerCategory").value,
          discount_text:
            document.getElementById("discountText").value,
          code:
            document.getElementById("discountCode").value,
          image_url:
            document.getElementById("offerImage").value
        })
      });

      message("adminMessage", "Deal published successfully.");
      offerForm.reset();

    } catch (error) {
      message("adminMessage", error.message);
    }
  });
}

// INITIALIZE THE CORRECT PAGE

loadDashboard();
loadAdmin();

if (document.getElementById("offerGrid") &&
    !document.getElementById("studentEmail")) {
  loadOffers();
}
