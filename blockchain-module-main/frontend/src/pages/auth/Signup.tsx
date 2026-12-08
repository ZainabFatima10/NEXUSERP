// src/pages/auth/Signup.tsx
import { useState, FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { UserPlus, Loader2, Headphones } from "lucide-react";
import { motion } from "framer-motion";
import { LogoMark } from "@/components/Logo";
import AuthLayout from "@/components/AuthLayout";
import { useAuth } from "@/contexts/AuthContext";
import FieldError from "@/components/FieldError";
import { validate, required, isEmail, minLength, noSpecialChars } from "@/lib/validation";

// Public self-signup only ever creates a Customer Portal account — admin-side
// roles (Admin / Customer Rep / Procurement Manager) are provisioned by an
// existing Admin via POST /api/auth/admin-create-user, not this form. See
// RBAC_WIRING.md.
const Signup = () => {
  const { signup, loading } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | null | undefined>>({});

  const validateName = () => validate(name, required("Name is required"), noSpecialChars());
  const validateEmail = () => validate(email, required("Email is required"), isEmail());
  const validatePassword = () => validate(password, required("Password is required"), minLength(8));
  const validateConfirm = () =>
    !confirmPassword.trim() ? "Please confirm your password"
    : confirmPassword !== password ? "Passwords do not match"
    : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs = {
      name: validateName(), email: validateEmail(),
      password: validatePassword(), confirmPassword: validateConfirm(),
    };
    setFieldErrors(errs);
    if (Object.values(errs).some(Boolean)) return;
    try {
      await signup(name, email, password);
      navigate("/portal", { replace: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not create account");
    }
  };

  return (
    <AuthLayout
      animation="signup-customer"
      formSide="right"
      animationIcon={Headphones}
      brand={
        <Link to="/" className="flex items-center justify-center gap-2 mb-5">
          <LogoMark size={36} />
          <div className="text-left">
            <p className="font-heading font-bold leading-tight">NEXUS ERP</p>
            <p className="text-[10px] text-muted-foreground leading-tight">PowerGrid Optimizer</p>
          </div>
        </Link>
      }
    >
          <h1 className="text-xl font-heading font-bold text-center">Create Your Customer Account</h1>
          <p className="text-sm text-muted-foreground text-center mt-1 mb-6">
            Log complaints by voice or chat and track them here. Staff accounts are
            provisioned by your DISCO's administrator, not this form.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5 pl-4">Full Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => setFieldErrors((f) => ({ ...f, name: validateName() }))}
                placeholder="John Doe"
                aria-invalid={!!error || !!fieldErrors.name}
                className="auth-input"
              />
              <FieldError message={fieldErrors.name} />
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5 pl-4">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => setFieldErrors((f) => ({ ...f, email: validateEmail() }))}
                placeholder="john@nexus.com"
                aria-invalid={!!error || !!fieldErrors.email}
                className="auth-input"
              />
              <FieldError message={fieldErrors.email} />
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5 pl-4">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onBlur={() => setFieldErrors((f) => ({ ...f, password: validatePassword() }))}
                placeholder="••••••••"
                aria-invalid={!!error || !!fieldErrors.password}
                className="auth-input"
              />
              <FieldError message={fieldErrors.password} />
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5 pl-4">Confirm Password</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                onBlur={() => setFieldErrors((f) => ({ ...f, confirmPassword: validateConfirm() }))}
                placeholder="••••••••"
                aria-invalid={!!error || !!fieldErrors.confirmPassword}
                className="auth-input"
              />
              <FieldError message={fieldErrors.confirmPassword} />
            </div>

            {error && (
              <motion.div
                role="alert"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0, x: [0, -5, 5, -3, 3, 0] }}
                transition={{ duration: 0.35 }}
                className="text-xs text-destructive bg-destructive/10 border border-destructive/30 rounded-2xl px-4 py-2.5"
              >
                {error}
              </motion.div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 font-semibold btn-navy flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />}
              Create Account
            </button>
          </form>

          <p className="text-center text-xs text-muted-foreground mt-5">
            Already have an account?{" "}
            <Link to="/login" className="text-primary font-medium hover:underline">
              Login
            </Link>
          </p>
    </AuthLayout>
  );
};

export default Signup;
