// src/pages/auth/Login.tsx
import { useState, FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, LogIn, Loader2, ShieldCheck } from "lucide-react";
import { motion } from "framer-motion";
import { LogoMark } from "@/components/Logo";
import AuthLayout from "@/components/AuthLayout";
import { useAuth } from "@/contexts/AuthContext";
import { ROLE_HOME } from "@/components/ProtectedRoute";
import FieldError from "@/components/FieldError";
import { validate, required, isEmail } from "@/lib/validation";

const Login = () => {
  const { login, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string | null; password?: string | null }>({});

  const emailError = fieldErrors.email;
  const passwordError = fieldErrors.password;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs = {
      email: validate(email, required("Email is required"), isEmail()),
      password: validate(password, required("Password is required")),
    };
    setFieldErrors(errs);
    if (errs.email || errs.password) return;
    try {
      const user = await login(email, password);
      navigate(from || ROLE_HOME[user.role] || "/admin", { replace: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Invalid credentials");
    }
  };

  return (
    <AuthLayout
      animation="login-security"
      formSide="left"
      animationIcon={ShieldCheck}
      brand={
        <Link to="/" className="flex items-center justify-center gap-2 mb-5">
          <LogoMark size={36} />
          <div className="text-left">
            <p className="font-heading font-bold leading-tight">NEXUS ERP</p>
            <p className="text-[10px] text-muted-foreground leading-tight">PowerGrid Optimizer</p>
          </div>
        </Link>
      }
      footer={
        <p className="text-center text-xs text-muted-foreground mt-6">
          <Link to="/" className="hover:text-foreground">
            ← Back to nexuserp.com
          </Link>
        </p>
      }
    >
          <h1 className="text-xl font-heading font-bold text-center">Login</h1>
          <p className="text-sm text-muted-foreground text-center mt-1 mb-6">
            Staff and Customer Portal accounts sign in here — you'll land on the
            right dashboard automatically.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5 pl-4">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => setFieldErrors((f) => ({ ...f, email: validate(email, required("Email is required"), isEmail()) }))}
                placeholder="admin@nexus.com"
                aria-invalid={!!error || !!emailError}
                className="auth-input"
              />
              <FieldError message={emailError} />
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5 pl-4">Password</label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onBlur={() => setFieldErrors((f) => ({ ...f, password: validate(password, required("Password is required")) }))}
                  placeholder="••••••••"
                  aria-invalid={!!error || !!passwordError}
                  className="auth-input pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <FieldError message={passwordError} />
            </div>

            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-1.5 text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-border"
                />
                Remember me
              </label>
              <button type="button" className="text-primary hover:underline">
                Forgot password?
              </button>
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
              {loading ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
              Login
            </button>
          </form>

          <p className="text-center text-xs text-muted-foreground mt-5">
            Don't have an account?{" "}
            <Link to="/signup" className="text-primary font-medium hover:underline">
              Sign up
            </Link>
          </p>
    </AuthLayout>
  );
};

export default Login;
