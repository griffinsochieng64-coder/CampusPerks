
-- =========================================
-- CAMPUSPERKS DATABASE
-- Kenya Student Discounts Platform
-- =========================================

-- STUDENT PROFILES

CREATE TABLE public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id)
        ON DELETE CASCADE,

    full_name TEXT NOT NULL DEFAULT '',

    role TEXT NOT NULL DEFAULT 'student'
        CHECK (role IN ('student', 'admin')),

    verified BOOLEAN NOT NULL DEFAULT FALSE,

    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- AUTOMATICALLY CREATE PROFILE AFTER REGISTRATION

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN

    INSERT INTO public.profiles (
        id,
        full_name
    )
    VALUES (
        NEW.id,
        COALESCE(
            NEW.raw_user_meta_data ->> 'full_name',
            ''
        )
    );

    RETURN NEW;

END;
$$;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();

-- STUDENT VERIFICATION REQUESTS

CREATE TABLE public.verification_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL UNIQUE
        REFERENCES public.profiles(id)
        ON DELETE CASCADE,

    institution TEXT NOT NULL,

    student_number TEXT NOT NULL,

    student_email TEXT,

    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
            status IN ('pending', 'approved', 'rejected')
        ),

    reviewed_by UUID REFERENCES public.profiles(id),

    reviewed_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- STUDENT DISCOUNTS AND DEALS

CREATE TABLE public.offers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    title TEXT NOT NULL,

    merchant TEXT NOT NULL,

    description TEXT NOT NULL,

    category TEXT NOT NULL,

    discount_text TEXT NOT NULL,

    code TEXT,

    image_url TEXT,

    active BOOLEAN DEFAULT TRUE,

    expires_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ENABLE ROW LEVEL SECURITY

ALTER TABLE public.profiles
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.verification_requests
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.offers
ENABLE ROW LEVEL SECURITY;

-- PROFILES: STUDENTS CAN READ THEIR OWN PROFILE

CREATE POLICY "Students read own profile"
ON public.profiles
FOR SELECT
TO authenticated
USING (auth.uid() = id);

-- PROFILES: STUDENTS CAN UPDATE THEIR OWN NAME

CREATE POLICY "Students update own name"
ON public.profiles
FOR UPDATE
TO authenticated
USING (auth.uid() = id)
WITH CHECK (
    auth.uid() = id
    AND role = 'student'
    AND verified = (
        SELECT p.verified
        FROM public.profiles p
        WHERE p.id = auth.uid()
    )
);

-- VERIFICATION: STUDENTS READ THEIR OWN REQUEST

CREATE POLICY "Read own verification"
ON public.verification_requests
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

-- OFFERS: PUBLIC CAN VIEW ACTIVE DEALS

CREATE POLICY "View active offers"
ON public.offers
FOR SELECT
TO anon, authenticated
USING (active = TRUE);

-- INDEXES FOR FASTER SEARCH

CREATE INDEX offers_category_idx
ON public.offers(category);

CREATE INDEX offers_created_idx
ON public.offers(created_at DESC);

CREATE INDEX verification_status_idx
ON public.verification_requests(status);

CREATE INDEX offers_active_idx
ON public.offers(active);

-- END OF CAMPUSPERKS DATABASE
