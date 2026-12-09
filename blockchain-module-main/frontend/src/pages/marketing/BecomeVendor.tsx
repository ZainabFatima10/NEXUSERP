// src/pages/marketing/BecomeVendor.tsx
import { Select } from "@/components/ui/select";
import { useState, useEffect, ChangeEvent } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2, ChevronRight, ChevronLeft, Upload, Plus, Trash2,
  Loader2, FileText, AlertCircle, Download, PartyPopper,
  Building2, MapPin, Wallet, Package, ClipboardCheck, Users, Landmark,
} from "lucide-react";
import { motion } from "framer-motion";
import Lottie from "@/components/Lottie";
import Navbar from "@/components/marketing/Navbar";
import Footer from "@/components/marketing/Footer";
import {
  getVendorCategories, getVendorTemplateUrl, parseVendorCatalogueFile, applyVendor,
  getVendorBanks, getVendorWalletProviders, checkVendorApplicationStep,
  VendorApplicationPayload, VendorApplicationItemInput, VendorDocumentUpload, VendorPayoutAccountInput, VendorBank,
  ParsedCatalogueRow, ParsedCatalogueInvalidRow,
} from "@/services/api";
import FieldError from "@/components/FieldError";
import {
  validate, required, isEmail, isInteger, isPositive, isNonNegative, min, max, minLength, maxLength,
  isPakistaniMobile, isPakistaniIBANChecksum, errorInputClass,
} from "@/lib/validation";
import { nonNegative, nonNegativeInputProps, nonNegativeIntProps } from "@/lib/nonNegative";

const BUSINESS_TYPES = ["Manufacturer", "Distributor", "Authorized Dealer", "Service Provider", "Other"];
const PK_PROVINCES = ["Punjab", "Sindh", "Khyber Pakhtunkhwa", "Balochistan", "Gilgit-Baltistan", "Azad Kashmir", "Islamabad Capital Territory"];
const EMPLOYEE_RANGES = ["1-10", "11-50", "51-200", "201-500", "500+"];
const DOC_TYPES: { value: string; label: string }[] = [
  { value: "ntn_certificate", label: "NTN Certificate" },
  { value: "registration_certificate", label: "Company Registration Certificate" },
  { value: "brochure", label: "Brochure (optional)" },
  { value: "authorization_letter", label: "Authorization Letter (optional)" },
];
const STEP_ICONS = [Building2, MapPin, Wallet, FileText, Package, Landmark, ClipboardCheck];
const STEPS = ["Company", "Contact & Location", "Commercial Terms", "Documents", "Catalogue", "Payout Details", "Review"];
const REQUIRED_DOCS = ["ntn_certificate", "registration_certificate"];
const MAX_DOC_BYTES = 5 * 1024 * 1024;
const DOC_TYPES_LABEL = "PDF, JPG, PNG, GIF, WEBP, DOC, DOCX, XLS, XLSX, CSV or TXT";

// File signatures, mirroring vendors.py's ALLOWED_DOC_MAGIC, so a renamed or
// broken file is caught on the Documents step instead of at Submit.
const ZIP = [[0x50, 0x4b, 0x03, 0x04]];
const OLE = [[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]];
const DOC_SIGNATURES: Record<string, number[][] | null> = {
  pdf: [[0x25, 0x50, 0x44, 0x46]],
  jpg: [[0xff, 0xd8, 0xff]], jpeg: [[0xff, 0xd8, 0xff]],
  png: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  gif: [[0x47, 0x49, 0x46, 0x38, 0x37, 0x61], [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]],
  webp: [[0x52, 0x49, 0x46, 0x46]],
  docx: ZIP, xlsx: ZIP, doc: OLE, xls: OLE,
  txt: null, csv: null, // plain text: no signature, must be UTF-8 without NUL bytes
};

async function checkDocFile(file: File): Promise<string | null> {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  if (!(ext in DOC_SIGNATURES)) return `${file.name}: unsupported file type. Use ${DOC_TYPES_LABEL}.`;
  if (file.size === 0) return `${file.name}: the file is empty`;
  if (file.size > MAX_DOC_BYTES) return `${file.name}: exceeds the 5 MB limit`;
  const mismatch = `${file.name}: the file's content doesn't match its .${ext} extension`;
  const signatures = DOC_SIGNATURES[ext];
  if (signatures === null) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.includes(0)) return mismatch;
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return `${file.name}: text files must be saved as UTF-8`;
    }
    return null;
  }
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (!signatures.some((sig) => sig.every((b, i) => head[i] === b))) return mismatch;
  if (ext === "webp" && String.fromCharCode(...head.slice(8, 12)) !== "WEBP") return mismatch;
  return null;
}

// Which step a server-side rejection at Submit belongs to (a fallback: every
// check also runs when Next is clicked on its own step).
function stepForServerError(message: string): number | null {
  const m = message.toLowerCase();
  if (/iban|wallet|payout|account_title|account title|bank/.test(m)) return 5;
  if (m.includes("ntn") || m.includes("business_type") || m.includes("year_established")) return 0;
  if (/\.(pdf|jpe?g|png|gif|webp|docx?|xlsx?|csv|txt)\b|file type|5 mb|file is empty|extension/.test(m)) return 3;
  if (m.includes("mobile") || m.includes("email") || m.includes("address")) return 1;
  if (m.includes("lead_time") || m.includes("min_order")) return 2;
  if (m.includes("item") || m.includes("price") || m.includes("catalogue")) return 4;
  return null;
}

const inputCls =
  "w-full h-11 px-4 rounded-xl bg-background border border-input text-foreground placeholder:text-muted-foreground/70 text-sm transition-[border-color,box-shadow] hover:border-primary/50 focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary/15";
const labelCls = "block text-xs font-medium text-muted-foreground mb-1.5";
const chipCls = (active: boolean) =>
  `text-xs px-3 py-1.5 rounded-full border transition-colors cursor-pointer ${
    active ? "bg-primary/10 border-primary/50 text-primary" : "bg-muted/60 border-border text-muted-foreground hover:border-primary/50"
  }`;

type FormState = Omit<VendorApplicationPayload, "items" | "consent" | "website_hp" | "payout_account">;

const emptyForm: FormState = {
  legal_company_name: "", trade_name: "", business_type: "", ntn: "", strn: "",
  secp_number: "", year_established: undefined, employee_range: "", website: "",
  categories: [],
  contact_name: "", contact_designation: "", order_email: "", mobile: "",
  alternate_phone: "", address: "", city: "", province: "", postal_code: "",
  coverage_provinces: [], coverage_cities: [],
  lead_time_days: undefined, payment_terms: "", min_order_value: undefined,
  warranty: "",
  certifications: [],
};

const BecomeVendor = () => {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [items, setItems] = useState<VendorApplicationItemInput[]>([]);
  const [documents, setDocuments] = useState<VendorDocumentUpload[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [citiesText, setCitiesText] = useState("");
  const [certsText, setCertsText] = useState("");
  const [consent, setConsent] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | null | undefined>>({});
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false); // validating a step after Next
  const [result, setResult] = useState<{ reference_code: string } | null>(null);

  const [parsing, setParsing] = useState(false);
  const [parsePreview, setParsePreview] = useState<{
    valid: ParsedCatalogueRow[];
    invalid: ParsedCatalogueInvalidRow[];
  } | null>(null);

  // Payout Details — the verified destination for the post-delivery payment
  // release, distinct from the informal bank fields on the Commercial Terms
  // step above. See VENDOR_PAYOUT_ACCOUNTS.md.
  const [payoutMethod, setPayoutMethod] = useState<"bank_account" | "mobile_wallet">("bank_account");
  const [payoutAccountTitle, setPayoutAccountTitle] = useState("");
  const [payoutBankName, setPayoutBankName] = useState("");
  const [payoutBranchCode, setPayoutBranchCode] = useState("");
  const [payoutIban, setPayoutIban] = useState("");
  const [payoutAccountNumber, setPayoutAccountNumber] = useState("");
  const [payoutWalletProvider, setPayoutWalletProvider] = useState("");
  const [payoutWalletNumber, setPayoutWalletNumber] = useState("");
  const [banks, setBanks] = useState<VendorBank[]>([]);
  const [walletProviders, setWalletProviders] = useState<VendorBank[]>([]);

  useEffect(() => {
    getVendorCategories().then((r) => setCategories(r.categories)).catch(() => {});
    getVendorBanks().then((r) => setBanks(r.banks)).catch(() => {});
    getVendorWalletProviders().then((r) => setWalletProviders(r.providers)).catch(() => {});
  }, []);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const toggleArrayValue = (key: "categories" | "coverage_provinces", value: string) => {
    setForm((f) => {
      const arr = f[key];
      return { ...f, [key]: arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value] };
    });
  };

  // ── Field-level validators (red border + message below) ─────────
  const setFieldError = (key: string, err: string | null) => setFieldErrors((f) => ({ ...f, [key]: err }));
  const vLegalName = () => validate(form.legal_company_name, required("Legal company name is required"));
  const vNtn = () => validate(form.ntn, required("NTN is required"));
  const vYearEstablished = () =>
    form.year_established === undefined ? null :
    validate(String(form.year_established), isInteger(), min(1900, "Enter a valid year"), max(new Date().getFullYear(), "Year cannot be in the future"));
  const vContactName = () => validate(form.contact_name, required("Contact name is required"));
  const vOrderEmail = () => validate(form.order_email, required("Order email is required"), isEmail());
  const vMobile = () => validate(form.mobile, required("Mobile number is required"), isPakistaniMobile());
  const vAddress = () => validate(form.address, required("Address is required"));
  const vCity = () => validate(form.city, required("City is required"));
  const vLeadTime = () =>
    form.lead_time_days === undefined ? null : validate(String(form.lead_time_days), isInteger(), isNonNegative());
  const vMinOrderValue = () =>
    form.min_order_value === undefined ? null : validate(String(form.min_order_value), isNonNegative());
  const vItemName = (idx: number) => validate(items[idx].name, required("Item name is required"));
  const vItemUnit = (idx: number) => validate(items[idx].unit, required("Unit is required"));
  const vItemPrice = (idx: number) => validate(String(items[idx].unit_price), isPositive("Price must be greater than 0"));
  const vItemMoq = (idx: number) =>
    items[idx].moq === undefined ? null : validate(String(items[idx].moq), isNonNegative());
  const vItemLeadTime = (idx: number) =>
    items[idx].lead_time_days === undefined ? null : validate(String(items[idx].lead_time_days), isInteger(), isNonNegative());

  const vBusinessType = () => (form.business_type ? null : "Business type is required");
  const vWebsite = () => {
    const w = (form.website || "").trim();
    return !w || /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(w) ? null : "Enter a valid website, e.g. https://example.com";
  };
  const vAltPhone = () => {
    const raw = (form.alternate_phone || "").trim();
    if (!raw) return null;
    return /^\+?[0-9]{10,13}$/.test(raw.replace(/[\s-]/g, "")) ? null : "Enter a valid phone number, e.g. 0515551234";
  };
  const vProvince = () => (form.province ? null : "Province is required");
  const vPostalCode = () => {
    const pc = (form.postal_code || "").trim();
    return !pc || /^[0-9]{5}$/.test(pc) ? null : "Postal code must be 5 digits";
  };
  // Same rule as vendor_payment_accounts.validate_payout_account on the server.
  const vPayoutTitle = () => {
    const base = validate(payoutAccountTitle, required("Account title is required"), minLength(3), maxLength(100));
    if (base) return base;
    return /^[A-Za-z .'-]+$/.test(payoutAccountTitle.trim().replace(/\s+/g, " "))
      ? null : "Use letters, spaces and . ' - only (no numbers or symbols like & or brackets)";
  };
  const vPayoutBank = () =>
    payoutMethod === "bank_account" ? validate(payoutBankName, required("Bank is required")) : null;
  const vPayoutIban = () =>
    payoutMethod === "bank_account" ? validate(payoutIban, required("IBAN is required"), isPakistaniIBANChecksum()) : null;
  const vPayoutAccountNumber = () => {
    if (payoutMethod !== "bank_account" || !payoutAccountNumber.trim()) return null;
    const digits = payoutAccountNumber.replace(/\D/g, "");
    return digits.length >= 8 && digits.length <= 20 ? null : "Account number must be 8-20 digits";
  };
  const vPayoutWalletProvider = () =>
    payoutMethod === "mobile_wallet" ? validate(payoutWalletProvider, required("Wallet provider is required")) : null;
  const vPayoutWalletNumber = () =>
    payoutMethod === "mobile_wallet" ? validate(payoutWalletNumber, required("Wallet number is required"), isPakistaniMobile()) : null;

  const formatIbanInput = (raw: string) => {
    const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
    return clean.match(/.{1,4}/g)?.join(" ") ?? clean;
  };

  const buildPayoutAccount = (): VendorPayoutAccountInput =>
    payoutMethod === "bank_account"
      ? {
          payout_method: "bank_account",
          account_title: payoutAccountTitle.trim(),
          bank_name: payoutBankName,
          branch_code: payoutBranchCode.trim() || undefined,
          iban: payoutIban.replace(/\s/g, ""),
          account_number: payoutAccountNumber.replace(/\D/g, "") || undefined,
        }
      : {
          payout_method: "mobile_wallet",
          account_title: payoutAccountTitle.trim(),
          wallet_provider: payoutWalletProvider,
          wallet_number: payoutWalletNumber,
        };

  // ── Step validation ──────────────────────────────────────────────
  // Every check the server makes for a step runs when Next is clicked on
  // that step, so nothing is first reported at Submit. Fields are marked
  // red and the messages are listed at the top.
  const validateStep = async (s: number): Promise<string[]> => {
    const e: string[] = [];
    const fe: Record<string, string | null> = {};
    const check = (key: string, err: string | null, prefix = "") => {
      fe[key] = err;
      if (err) e.push(prefix + err);
    };
    if (s === 0) {
      check("legal_company_name", vLegalName());
      check("business_type", vBusinessType());
      check("ntn", vNtn());
      check("year_established", vYearEstablished());
      check("website", vWebsite());
    }
    if (s === 1) {
      check("contact_name", vContactName());
      check("order_email", vOrderEmail());
      check("mobile", vMobile());
      check("alternate_phone", vAltPhone());
      check("address", vAddress());
      check("city", vCity());
      check("province", vProvince());
      check("postal_code", vPostalCode());
    }
    if (s === 2) {
      check("lead_time_days", vLeadTime());
      check("min_order_value", vMinOrderValue());
    }
    if (s === 3) {
      for (const dt of DOC_TYPES) {
        const doc = documents.find((d) => d.doc_type === dt.value);
        if (!doc) check(`doc_${dt.value}`, REQUIRED_DOCS.includes(dt.value) ? `${dt.label} is required` : null);
        else check(`doc_${dt.value}`, await checkDocFile(doc.file));
      }
    }
    if (s === 4) {
      if (items.length === 0) e.push("Add at least one catalogue item (manually or via upload) before continuing");
      items.forEach((_, idx) => {
        const prefix = `Item ${idx + 1}: `;
        check(`item_${idx}_name`, vItemName(idx), prefix);
        check(`item_${idx}_unit`, vItemUnit(idx), prefix);
        check(`item_${idx}_price`, vItemPrice(idx), prefix);
        check(`item_${idx}_moq`, vItemMoq(idx), prefix);
        check(`item_${idx}_lead`, vItemLeadTime(idx), prefix);
      });
    }
    if (s === 5) {
      check("payoutTitle", vPayoutTitle());
      if (payoutMethod === "bank_account") {
        check("payoutBank", vPayoutBank());
        check("payoutIban", vPayoutIban());
        check("payoutAccountNumber", vPayoutAccountNumber());
      } else {
        check("payoutWalletProvider", vPayoutWalletProvider());
        check("payoutWalletNumber", vPayoutWalletNumber());
      }
    }
    // Checks that need the database (an NTN, IBAN or wallet number already
    // registered) — only once the step's own fields are valid. If the check
    // itself can't run (network, rate limit) the step isn't blocked: the
    // server checks again at Submit.
    if (e.length === 0 && (s === 0 || s === 5)) {
      try {
        const res = await checkVendorApplicationStep(
          s === 0 ? { ntn: form.ntn.trim() } : { payout_account: buildPayoutAccount() },
        );
        if (res.errors.ntn) check("ntn", res.errors.ntn);
        if (res.errors.payout_account) {
          const msg = res.errors.payout_account.join("; ");
          check(payoutMethod === "bank_account" ? "payoutIban" : "payoutWalletNumber", msg);
        }
      } catch {
        /* checked again at Submit */
      }
    }
    setFieldErrors((f) => ({ ...f, ...fe }));
    return e;
  };

  const goNext = async () => {
    if (checking) return;
    setChecking(true);
    const e = await validateStep(step).finally(() => setChecking(false));
    if (e.length) {
      setErrors(e);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setErrors([]);
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };
  const goBack = () => { setErrors([]); setStep((s) => Math.max(s - 1, 0)); };

  // ── Catalogue: manual rows ───────────────────────────────────────
  const addManualRow = () => setItems((rows) => [...rows, { name: "", unit: "units", unit_price: 0 }]);
  const updateRow = (idx: number, patch: Partial<VendorApplicationItemInput>) =>
    setItems((rows) => rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  const removeRow = (idx: number) => {
    setItems((rows) => rows.filter((_, i) => i !== idx));
    setFieldErrors((f) => {
      const next = { ...f };
      delete next[`item_${idx}_name`]; delete next[`item_${idx}_unit`];
      delete next[`item_${idx}_price`]; delete next[`item_${idx}_moq`]; delete next[`item_${idx}_lead`];
      return next;
    });
  };

  // ── Catalogue: file upload/preview ───────────────────────────────
  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsing(true);
    setParsePreview(null);
    try {
      const res = await parseVendorCatalogueFile(file);
      setParsePreview({ valid: res.valid_rows, invalid: res.invalid_rows });
    } catch (err: unknown) {
      setErrors([err instanceof Error ? err.message : "Could not parse file"]);
    } finally {
      setParsing(false);
      e.target.value = "";
    }
  };

  const mergeParsedRows = () => {
    if (!parsePreview) return;
    const toAdd: VendorApplicationItemInput[] = parsePreview.valid
      .filter((r) => r.name && r.unit && r.unit_price != null)
      .map((r) => ({
        name: r.name as string,
        sku: r.sku || undefined,
        category: r.category || undefined,
        description: r.description || undefined,
        unit: r.unit as string,
        unit_price: r.unit_price as number,
        moq: r.moq ?? undefined,
        lead_time_days: r.lead_time_days ?? undefined,
      }));
    setItems((rows) => [...rows, ...toAdd]);
    setParsePreview(null);
  };

  // ── Documents ─────────────────────────────────────────────────────
  const handleDocUpload = (docType: string) => async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const err = await checkDocFile(file);
    setFieldError(`doc_${docType}`, err);
    if (err) return;
    setDocuments((docs) => [...docs.filter((d) => d.doc_type !== docType), { file, doc_type: docType }]);
  };
  const removeDoc = (docType: string) => {
    setDocuments((docs) => docs.filter((d) => d.doc_type !== docType));
    setFieldError(`doc_${docType}`, null);
  };

  // ── Submit ────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (!consent) { setErrors(["Tick the confirmation box above to submit"]); return; }

    setSubmitting(true);
    setErrors([]);
    try {
      const payout_account = buildPayoutAccount();
      const payload: VendorApplicationPayload = {
        ...form,
        coverage_cities: citiesText.split(",").map((c) => c.trim()).filter(Boolean),
        certifications: certsText.split(",").map((c) => c.trim()).filter(Boolean),
        items,
        payout_account,
        consent,
        website_hp: honeypot,
      };
      const res = await applyVendor(payload, documents);
      setResult({ reference_code: res.reference_code });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Submission failed — please try again";
      // Normally caught on its own step already — if not (e.g. someone else
      // registered the same IBAN meanwhile), take the applicant to that step.
      const target = stepForServerError(message);
      if (target !== null) setStep(target);
      setErrors([target !== null ? `Please fix this on the ${STEPS[target]} step: ${message}` : message]);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setSubmitting(false);
    }
  };

  // ── Success screen ───────────────────────────────────────────────
  if (result) {
    return (
      <div className="marketing min-h-screen">
        <Navbar />
        <div className="max-w-xl mx-auto px-5 pt-40 pb-28 text-center">
          <Lottie name="success" icon={PartyPopper} loop={false} compact className="w-32 mx-auto mb-4" />
          <h1 className="text-2xl font-heading font-bold text-foreground mb-2">Application Received</h1>
          <p className="text-muted-foreground mb-6">
            Your reference number is below. We'll email you the moment a decision is made.
          </p>
          <div className="font-mono text-xl font-bold text-primary bg-muted/60 border border-border rounded-xl py-4 mb-8">
            {result.reference_code}
          </div>
          <Link to="/" className="inline-block px-7 py-2.5 btn-navy text-sm font-medium">
            Back to Home
          </Link>
        </div>
        <Footer />
      </div>
    );
  }

  return (
    <div className="marketing min-h-screen">
      <Navbar />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-28 pb-24">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-[28px] border border-border bg-card shadow-pop overflow-hidden"
        >
        <div className="flex items-center gap-6 px-6 sm:px-10 py-7 border-b border-border">
          <div className="flex-1 min-w-0">
            <h1 className="text-3xl sm:text-4xl font-heading font-bold text-foreground mb-2">Become a Vendor</h1>
            <p className="text-muted-foreground max-w-xl">
              Apply to supply NEXUS ERP's procurement network. No account needed — once approved,
              order requests come straight to your inbox with a one-click Accept/Reject.
            </p>
          </div>
          <Lottie name="vendor-handshake" icon={Users} compact className="hidden md:block w-28 flex-shrink-0" />
        </div>

        <div className="grid lg:grid-cols-[250px_minmax(0,1fr)]">
        {/* Stepper — vertical rail on desktop, scrolling row on mobile */}
        <div className="flex lg:flex-col gap-1 lg:gap-0 overflow-x-auto scroll-thin px-4 py-4 lg:px-0 lg:py-8 border-b lg:border-b-0 lg:border-r border-border">
          {STEPS.map((label, i) => {
            const StepIcon = STEP_ICONS[i];
            return (
              <div key={label} className="flex lg:flex-row-reverse items-center flex-shrink-0 lg:pr-0">
                {/* Rail + node */}
                <div className="hidden lg:flex flex-col items-center self-stretch w-0 relative">
                  <span className={`absolute top-0 bottom-0 w-px ${i < step ? "bg-primary" : "bg-border"}`} />
                  <span className={`relative my-auto w-2 h-2 rounded-full border ${i <= step ? "bg-primary border-primary" : "bg-card border-border"}`} />
                </div>
                <div className="flex flex-col lg:flex-row-reverse items-center gap-1.5 lg:gap-3 px-2 lg:px-5 lg:py-3.5 lg:flex-1 lg:justify-start">
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 transition-colors duration-300 ${
                      i < step ? "bg-primary/15 text-primary" : i === step ? "bg-primary text-primary-foreground shadow-glow-primary" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {i < step ? <CheckCircle2 size={17} /> : <StepIcon size={17} />}
                  </div>
                  <span className={`text-[11px] lg:text-sm whitespace-nowrap lg:flex-1 lg:text-right ${i === step ? "text-foreground font-medium" : "text-muted-foreground"}`}>{label}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-5 sm:p-8 lg:p-10 min-w-0">
        {errors.length > 0 && (
          <div className="mb-6 bg-destructive/10 border border-destructive/30 rounded-xl p-4 flex items-start gap-3">
            <AlertCircle size={18} className="text-destructive flex-shrink-0 mt-0.5" />
            <ul className="text-sm text-destructive space-y-1">
              {errors.map((er) => <li key={er}>{er}</li>)}
            </ul>
          </div>
        )}

        <div>
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          >
          {/* STEP 0 — Company */}
          {step === 0 && (
            <div className="space-y-4">
              <h2 className="text-lg font-heading font-bold text-foreground mb-1">Company Details</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Legal Company Name *</label>
                  <input
                    className={`${inputCls} ${fieldErrors.legal_company_name ? errorInputClass : ""}`}
                    value={form.legal_company_name}
                    onChange={(e) => update("legal_company_name", e.target.value)}
                    onBlur={() => setFieldError("legal_company_name", vLegalName())}
                  />
                  <FieldError message={fieldErrors.legal_company_name} />
                </div>
                <div>
                  <label className={labelCls}>Trade / Brand Name</label>
                  <input className={inputCls} value={form.trade_name} onChange={(e) => update("trade_name", e.target.value)} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Business Type *</label>
                <div className="flex flex-wrap gap-2">
                  {BUSINESS_TYPES.map((t) => (
                    <button key={t} type="button" className={chipCls(form.business_type === t)} onClick={() => { update("business_type", t); setFieldError("business_type", null); }}>
                      {t}
                    </button>
                  ))}
                </div>
                <FieldError message={fieldErrors.business_type} />
              </div>
              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>NTN *</label>
                  <input
                    className={`${inputCls} ${fieldErrors.ntn ? errorInputClass : ""}`}
                    value={form.ntn}
                    onChange={(e) => update("ntn", e.target.value)}
                    onBlur={() => setFieldError("ntn", vNtn())}
                  />
                  <FieldError message={fieldErrors.ntn} />
                </div>
                <div>
                  <label className={labelCls}>STRN / Sales Tax Reg.</label>
                  <input className={inputCls} value={form.strn} onChange={(e) => update("strn", e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>SECP Registration No.</label>
                  <input className={inputCls} value={form.secp_number} onChange={(e) => update("secp_number", e.target.value)} />
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>Year Established</label>
                  <input
                    type="number" {...nonNegativeIntProps}
                    className={`${inputCls} ${fieldErrors.year_established ? errorInputClass : ""}`}
                    value={form.year_established ?? ""}
                    onChange={(e) => update("year_established", nonNegative(e.target.value) ? Number(nonNegative(e.target.value)) : undefined)}
                    onBlur={() => setFieldError("year_established", vYearEstablished())}
                  />
                  <FieldError message={fieldErrors.year_established} />
                </div>
                <div>
                  <label className={labelCls}>Employees</label>
                  <Select className={inputCls} value={form.employee_range} onChange={(e) => update("employee_range", e.target.value)}>
                    <option value="">Select range</option>
                    {EMPLOYEE_RANGES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </Select>
                </div>
                <div>
                  <label className={labelCls}>Website</label>
                  <input
                    className={`${inputCls} ${fieldErrors.website ? errorInputClass : ""}`}
                    placeholder="https://" value={form.website}
                    onChange={(e) => update("website", e.target.value)}
                    onBlur={() => setFieldError("website", vWebsite())}
                  />
                  <FieldError message={fieldErrors.website} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Product Categories Supplied</label>
                <div className="flex flex-wrap gap-2">
                  {categories.map((c) => (
                    <button key={c} type="button" className={chipCls(form.categories.includes(c))} onClick={() => toggleArrayValue("categories", c)}>
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 1 — Contact & Location */}
          {step === 1 && (
            <div className="space-y-4">
              <h2 className="text-lg font-heading font-bold text-foreground mb-1">Contact &amp; Location</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Primary Contact Name *</label>
                  <input
                    className={`${inputCls} ${fieldErrors.contact_name ? errorInputClass : ""}`}
                    value={form.contact_name}
                    onChange={(e) => update("contact_name", e.target.value)}
                    onBlur={() => setFieldError("contact_name", vContactName())}
                  />
                  <FieldError message={fieldErrors.contact_name} />
                </div>
                <div>
                  <label className={labelCls}>Designation</label>
                  <input className={inputCls} value={form.contact_designation} onChange={(e) => update("contact_designation", e.target.value)} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Order Email *</label>
                <input
                  type="email"
                  className={`${inputCls} ${fieldErrors.order_email ? errorInputClass : ""}`}
                  placeholder="orders@yourcompany.com"
                  value={form.order_email}
                  onChange={(e) => update("order_email", e.target.value)}
                  onBlur={() => setFieldError("order_email", vOrderEmail())}
                />
                <FieldError message={fieldErrors.order_email} />
                <p className="text-xs text-muted-foreground mt-1">Purchase order requests will be sent here — we'll email a verification link too.</p>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Mobile *</label>
                  <input
                    className={`${inputCls} ${fieldErrors.mobile ? errorInputClass : ""}`}
                    placeholder="03XXXXXXXXX"
                    value={form.mobile}
                    onChange={(e) => update("mobile", e.target.value)}
                    onBlur={() => setFieldError("mobile", vMobile())}
                  />
                  <FieldError message={fieldErrors.mobile} />
                </div>
                <div>
                  <label className={labelCls}>Alternate Phone</label>
                  <input
                    className={`${inputCls} ${fieldErrors.alternate_phone ? errorInputClass : ""}`}
                    value={form.alternate_phone}
                    onChange={(e) => update("alternate_phone", e.target.value)}
                    onBlur={() => setFieldError("alternate_phone", vAltPhone())}
                  />
                  <FieldError message={fieldErrors.alternate_phone} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Registered Address *</label>
                <textarea
                  className={`${inputCls} !h-auto py-2.5 ${fieldErrors.address ? errorInputClass : ""}`}
                  rows={2}
                  value={form.address}
                  onChange={(e) => update("address", e.target.value)}
                  onBlur={() => setFieldError("address", vAddress())}
                />
                <FieldError message={fieldErrors.address} />
              </div>
              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>City *</label>
                  <input
                    className={`${inputCls} ${fieldErrors.city ? errorInputClass : ""}`}
                    value={form.city}
                    onChange={(e) => update("city", e.target.value)}
                    onBlur={() => setFieldError("city", vCity())}
                  />
                  <FieldError message={fieldErrors.city} />
                </div>
                <div>
                  <label className={labelCls}>Province *</label>
                  <Select
                    className={`${inputCls} ${fieldErrors.province ? errorInputClass : ""}`}
                    value={form.province}
                    onChange={(e) => { update("province", e.target.value); setFieldError("province", e.target.value ? null : "Province is required"); }}
                  >
                    <option value="">Select province</option>
                    {PK_PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </Select>
                  <FieldError message={fieldErrors.province} />
                </div>
                <div>
                  <label className={labelCls}>Postal Code</label>
                  <input
                    className={`${inputCls} ${fieldErrors.postal_code ? errorInputClass : ""}`}
                    inputMode="numeric" maxLength={5}
                    value={form.postal_code}
                    onChange={(e) => update("postal_code", e.target.value)}
                    onBlur={() => setFieldError("postal_code", vPostalCode())}
                  />
                  <FieldError message={fieldErrors.postal_code} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Delivery Coverage — Provinces</label>
                <div className="flex flex-wrap gap-2">
                  {PK_PROVINCES.map((p) => (
                    <button key={p} type="button" className={chipCls(form.coverage_provinces.includes(p))} onClick={() => toggleArrayValue("coverage_provinces", p)}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className={labelCls}>Delivery Coverage — Cities (comma-separated)</label>
                <input className={inputCls} placeholder="Lahore, Karachi, Islamabad" value={citiesText} onChange={(e) => setCitiesText(e.target.value)} />
              </div>
            </div>
          )}

          {/* STEP 2 — Commercial Terms */}
          {step === 2 && (
            <div className="space-y-4">
              <h2 className="text-lg font-heading font-bold text-foreground mb-1">Commercial Terms</h2>
              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>Standard Lead Time (days)</label>
                  <input
                    type="number" {...nonNegativeIntProps}
                    className={`${inputCls} ${fieldErrors.lead_time_days ? errorInputClass : ""}`}
                    value={form.lead_time_days ?? ""}
                    onChange={(e) => update("lead_time_days", nonNegative(e.target.value) ? Number(nonNegative(e.target.value)) : undefined)}
                    onBlur={() => setFieldError("lead_time_days", vLeadTime())}
                  />
                  <FieldError message={fieldErrors.lead_time_days} />
                </div>
                <div>
                  <label className={labelCls}>Payment Terms</label>
                  <input className={inputCls} placeholder="e.g. Net 30" value={form.payment_terms} onChange={(e) => update("payment_terms", e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>Minimum Order Value (PKR)</label>
                  <input
                    type="number" {...nonNegativeInputProps}
                    className={`${inputCls} ${fieldErrors.min_order_value ? errorInputClass : ""}`}
                    value={form.min_order_value ?? ""}
                    onChange={(e) => update("min_order_value", nonNegative(e.target.value) ? Number(nonNegative(e.target.value)) : undefined)}
                    onBlur={() => setFieldError("min_order_value", vMinOrderValue())}
                  />
                  <FieldError message={fieldErrors.min_order_value} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Warranty</label>
                <input className={inputCls} value={form.warranty} onChange={(e) => update("warranty", e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>Certifications (comma-separated — ISO, PEC, NEPRA, etc.)</label>
                <input className={inputCls} placeholder="ISO 9001, PEC Licensed" value={certsText} onChange={(e) => setCertsText(e.target.value)} />
              </div>
            </div>
          )}

          {/* STEP 3 — Documents */}
          {step === 3 && (
            <div className="space-y-4">
              <h2 className="text-lg font-heading font-bold text-foreground mb-1">Documents</h2>
              <p className="text-sm text-muted-foreground mb-2">PDF, image (JPG, PNG, GIF, WEBP), Word, Excel, CSV or text — max 5 MB each.</p>
              {DOC_TYPES.map((dt) => {
                const existing = documents.find((d) => d.doc_type === dt.value);
                const docError = fieldErrors[`doc_${dt.value}`];
                return (
                  <div key={dt.value}>
                  <div className={`flex items-center justify-between gap-3 bg-background border rounded-xl px-4 py-3 ${docError ? "border-destructive" : "border-border"}`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <FileText size={18} className="text-muted-foreground flex-shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm text-foreground">{dt.label}{REQUIRED_DOCS.includes(dt.value) ? " *" : ""}</p>
                        {existing && <p className="text-xs text-primary truncate">{existing.file.name}</p>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {existing && (
                        <button type="button" onClick={() => removeDoc(dt.value)} className="text-muted-foreground hover:text-destructive">
                          <Trash2 size={16} />
                        </button>
                      )}
                      <label className="text-xs font-medium px-3 py-1.5 rounded-full bg-primary/10 hover:bg-primary/20 cursor-pointer text-primary transition-colors">
                        {existing ? "Replace" : "Upload"}
                        <input type="file" accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt" className="hidden" onChange={handleDocUpload(dt.value)} />
                      </label>
                    </div>
                  </div>
                  <FieldError message={docError} />
                  </div>
                );
              })}
            </div>
          )}

          {/* STEP 4 — Catalogue */}
          {step === 4 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <h2 className="text-lg font-heading font-bold text-foreground mb-1">Items &amp; Unit Prices</h2>
                <a href={getVendorTemplateUrl()} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
                  <Download size={14} /> Download template
                </a>
              </div>

              <div className="border border-dashed border-border rounded-xl p-5 text-center">
                <Upload size={22} className="mx-auto text-muted-foreground mb-2" />
                <p className="text-sm text-muted-foreground mb-2">Drop or choose a .xlsx / .xls / .csv catalogue file</p>
                <label className="inline-block text-xs font-medium px-4 py-2 rounded-lg bg-muted hover:bg-muted cursor-pointer text-foreground">
                  {parsing ? <Loader2 size={14} className="inline animate-spin mr-1" /> : null}
                  Choose File
                  <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFileUpload} disabled={parsing} />
                </label>
              </div>

              {parsePreview && (
                <div className="bg-muted/60 border border-border rounded-xl p-4 space-y-3">
                  <p className="text-sm text-foreground">
                    {parsePreview.valid.length} valid row{parsePreview.valid.length === 1 ? "" : "s"}
                    {parsePreview.invalid.length > 0 && (
                      <span className="text-warning"> · {parsePreview.invalid.length} row(s) need fixing</span>
                    )}
                  </p>
                  {parsePreview.invalid.length > 0 && (
                    <div className="max-h-40 overflow-y-auto scroll-thin space-y-1">
                      {parsePreview.invalid.map((r) => (
                        <div key={r.row_number} className="text-xs text-muted-foreground">
                          Row {r.row_number} ({r.name || "unnamed"}): {r.errors.join(", ")}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button type="button" onClick={mergeParsedRows} disabled={parsePreview.valid.length === 0} className="text-xs font-medium px-3 py-1.5 rounded-lg bg-accent/20 text-primary disabled:opacity-40">
                      Add {parsePreview.valid.length} valid row(s) to grid
                    </button>
                    <button type="button" onClick={() => setParsePreview(null)} className="text-xs font-medium px-3 py-1.5 rounded-lg bg-muted text-muted-foreground">
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto scroll-thin">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground uppercase">
                      <th className="py-2 pr-2">Name *</th>
                      <th className="py-2 pr-2">SKU</th>
                      <th className="py-2 pr-2">Category</th>
                      <th className="py-2 pr-2">Unit *</th>
                      <th className="py-2 pr-2">Price (PKR) *</th>
                      <th className="py-2 pr-2">MOQ</th>
                      <th className="py-2 pr-2">Lead (days)</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, idx) => (
                      <tr key={idx} className="border-t border-border align-top">
                        <td className="py-1.5 pr-2">
                          <input
                            className={`${inputCls} ${fieldErrors[`item_${idx}_name`] ? errorInputClass : ""}`}
                            value={item.name}
                            onChange={(e) => updateRow(idx, { name: e.target.value })}
                            onBlur={() => setFieldError(`item_${idx}_name`, vItemName(idx))}
                          />
                          <FieldError message={fieldErrors[`item_${idx}_name`]} />
                        </td>
                        <td className="py-1.5 pr-2"><input className={inputCls} value={item.sku || ""} onChange={(e) => updateRow(idx, { sku: e.target.value })} /></td>
                        <td className="py-1.5 pr-2">
                          <Select className={inputCls} value={item.category || ""} onChange={(e) => updateRow(idx, { category: e.target.value })}>
                            <option value="">—</option>
                            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                          </Select>
                        </td>
                        <td className="py-1.5 pr-2">
                          <input
                            className={`${inputCls} ${fieldErrors[`item_${idx}_unit`] ? errorInputClass : ""}`}
                            value={item.unit}
                            onChange={(e) => updateRow(idx, { unit: e.target.value })}
                            onBlur={() => setFieldError(`item_${idx}_unit`, vItemUnit(idx))}
                          />
                          <FieldError message={fieldErrors[`item_${idx}_unit`]} />
                        </td>
                        <td className="py-1.5 pr-2">
                          <input
                            type="number" {...nonNegativeInputProps}
                            className={`${inputCls} ${fieldErrors[`item_${idx}_price`] ? errorInputClass : ""}`}
                            value={item.unit_price}
                            onChange={(e) => updateRow(idx, { unit_price: Number(nonNegative(e.target.value)) })}
                            onBlur={() => setFieldError(`item_${idx}_price`, vItemPrice(idx))}
                          />
                          <FieldError message={fieldErrors[`item_${idx}_price`]} />
                        </td>
                        <td className="py-1.5 pr-2">
                          <input
                            type="number" {...nonNegativeInputProps}
                            className={`${inputCls} ${fieldErrors[`item_${idx}_moq`] ? errorInputClass : ""}`}
                            value={item.moq ?? ""}
                            onChange={(e) => updateRow(idx, { moq: nonNegative(e.target.value) ? Number(nonNegative(e.target.value)) : undefined })}
                            onBlur={() => setFieldError(`item_${idx}_moq`, vItemMoq(idx))}
                          />
                          <FieldError message={fieldErrors[`item_${idx}_moq`]} />
                        </td>
                        <td className="py-1.5 pr-2">
                          <input
                            type="number" {...nonNegativeIntProps}
                            className={`${inputCls} ${fieldErrors[`item_${idx}_lead`] ? errorInputClass : ""}`}
                            value={item.lead_time_days ?? ""}
                            onChange={(e) => updateRow(idx, { lead_time_days: nonNegative(e.target.value) ? Number(nonNegative(e.target.value)) : undefined })}
                            onBlur={() => setFieldError(`item_${idx}_lead`, vItemLeadTime(idx))}
                          />
                          <FieldError message={fieldErrors[`item_${idx}_lead`]} />
                        </td>
                        <td className="py-1.5"><button type="button" onClick={() => removeRow(idx)} className="text-muted-foreground hover:text-destructive"><Trash2 size={15} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" onClick={addManualRow} className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-muted hover:bg-muted text-foreground">
                <Plus size={14} /> Add Row
              </button>
            </div>
          )}

          {/* STEP 5 — Payout Details */}
          {step === 5 && (
            <div className="space-y-5">
              <h2 className="text-lg font-heading font-bold text-foreground mb-1">Payout Details</h2>
              <p className="text-sm text-muted-foreground">
                Where NEXUS ERP sends your money. Payouts are released after a buyer confirms delivery and
                approves receipt — this account is verified by our team before your first order can be approved.
              </p>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPayoutMethod("bank_account")}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                    payoutMethod === "bank_account" ? "bg-primary/10 border-primary/50 text-primary" : "bg-muted/60 border-border text-muted-foreground hover:border-primary/50"
                  }`}
                >
                  Bank Account
                </button>
                <button
                  type="button"
                  onClick={() => setPayoutMethod("mobile_wallet")}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                    payoutMethod === "mobile_wallet" ? "bg-primary/10 border-primary/50 text-primary" : "bg-muted/60 border-border text-muted-foreground hover:border-primary/50"
                  }`}
                >
                  Mobile Wallet
                </button>
              </div>

              <div>
                <label className={labelCls}>Account Title *</label>
                <input
                  className={`${inputCls} ${fieldErrors.payoutTitle ? errorInputClass : ""}`}
                  value={payoutAccountTitle}
                  onChange={(e) => setPayoutAccountTitle(e.target.value)}
                  onBlur={() => setFieldError("payoutTitle", vPayoutTitle())}
                  placeholder="Name exactly as registered with the bank or wallet"
                />
                <FieldError message={fieldErrors.payoutTitle} />
              </div>

              {payoutMethod === "bank_account" ? (
                <>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls}>Bank *</label>
                      <input
                        list="pk-banks"
                        className={`${inputCls} ${fieldErrors.payoutBank ? errorInputClass : ""}`}
                        value={payoutBankName}
                        onChange={(e) => setPayoutBankName(e.target.value)}
                        onBlur={() => setFieldError("payoutBank", vPayoutBank())}
                        placeholder="Start typing to search…"
                      />
                      <datalist id="pk-banks">
                        {banks.map((b) => <option key={b.value} value={b.value} />)}
                      </datalist>
                      <FieldError message={fieldErrors.payoutBank} />
                    </div>
                    <div>
                      <label className={labelCls}>Branch Code</label>
                      <input className={inputCls} value={payoutBranchCode} onChange={(e) => setPayoutBranchCode(e.target.value)} placeholder="Optional" />
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>IBAN *</label>
                    <input
                      className={`${inputCls} font-mono ${fieldErrors.payoutIban ? errorInputClass : ""}`}
                      value={payoutIban}
                      onChange={(e) => setPayoutIban(formatIbanInput(e.target.value))}
                      onBlur={() => setFieldError("payoutIban", vPayoutIban())}
                      placeholder="PK36 SCBL 0000 0011 2345 6702"
                    />
                    <FieldError message={fieldErrors.payoutIban} />
                  </div>
                  <div>
                    <label className={labelCls}>Account Number</label>
                    <input
                      className={`${inputCls} font-mono ${fieldErrors.payoutAccountNumber ? errorInputClass : ""}`}
                      value={payoutAccountNumber}
                      onChange={(e) => setPayoutAccountNumber(e.target.value)}
                      onBlur={() => setFieldError("payoutAccountNumber", vPayoutAccountNumber())}
                      placeholder="Optional — digits only"
                    />
                    <FieldError message={fieldErrors.payoutAccountNumber} />
                  </div>
                </>
              ) : (
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>Wallet Provider *</label>
                    <Select
                      className={`${inputCls} ${fieldErrors.payoutWalletProvider ? errorInputClass : ""}`}
                      value={payoutWalletProvider}
                      onChange={(e) => setPayoutWalletProvider(e.target.value)}
                      onBlur={() => setFieldError("payoutWalletProvider", vPayoutWalletProvider())}
                    >
                      <option value="">Select provider</option>
                      {walletProviders.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </Select>
                    <FieldError message={fieldErrors.payoutWalletProvider} />
                  </div>
                  <div>
                    <label className={labelCls}>Wallet Number *</label>
                    <input
                      className={`${inputCls} font-mono ${fieldErrors.payoutWalletNumber ? errorInputClass : ""}`}
                      value={payoutWalletNumber}
                      onChange={(e) => setPayoutWalletNumber(e.target.value)}
                      onBlur={() => setFieldError("payoutWalletNumber", vPayoutWalletNumber())}
                      placeholder="03XXXXXXXXX"
                    />
                    <FieldError message={fieldErrors.payoutWalletNumber} />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 6 — Review & Submit */}
          {step === 6 && (
            <div className="space-y-5">
              <h2 className="text-lg font-heading font-bold text-foreground mb-1">Review &amp; Submit</h2>
              <div className="grid sm:grid-cols-2 gap-4 text-sm">
                <div className="bg-background border border-border rounded-xl p-4">
                  <p className="text-muted-foreground text-xs uppercase mb-1">Company</p>
                  <p className="text-foreground">{form.legal_company_name} ({form.business_type})</p>
                  <p className="text-muted-foreground">{form.city}, {form.province}</p>
                </div>
                <div className="bg-background border border-border rounded-xl p-4">
                  <p className="text-muted-foreground text-xs uppercase mb-1">Contact</p>
                  <p className="text-foreground">{form.contact_name}</p>
                  <p className="text-muted-foreground">{form.order_email} · {form.mobile}</p>
                </div>
                <div className="bg-background border border-border rounded-xl p-4">
                  <p className="text-muted-foreground text-xs uppercase mb-1">Catalogue</p>
                  <p className="text-foreground">{items.length} item(s) · {documents.length} document(s) attached</p>
                </div>
                <div className="bg-background border border-border rounded-xl p-4">
                  <p className="text-muted-foreground text-xs uppercase mb-1">Payout Account</p>
                  <p className="text-foreground">{payoutAccountTitle || "—"}</p>
                  <p className="text-muted-foreground font-mono">
                    {payoutMethod === "bank_account"
                      ? `${payoutBankName || "—"} · •••• ${payoutIban.replace(/\s/g, "").slice(-4) || "----"}`
                      : `${walletProviders.find((p) => p.value === payoutWalletProvider)?.label || "—"} · •••• ${payoutWalletNumber.slice(-4) || "----"}`}
                  </p>
                </div>
              </div>

              {/* Honeypot — hidden from real users via CSS, bots fill every field */}
              <input
                type="text" tabIndex={-1} autoComplete="off" value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
                className="absolute opacity-0 pointer-events-none -z-10 w-0 h-0"
                aria-hidden="true"
              />

              <label className="flex items-start gap-3 cursor-pointer">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
                <span className="text-sm text-muted-foreground">
                  I confirm the information provided is accurate and agree to NEXUS ERP's vendor terms.
                  I understand this submission does not guarantee approval.
                </span>
              </label>

              <button
                type="button" onClick={handleSubmit} disabled={submitting}
                className="w-full h-12 font-semibold btn-navy disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {submitting ? <Loader2 size={16} className="animate-spin" /> : null}
                Submit Application
              </button>
            </div>
          )}

          </motion.div>

          {/* Nav buttons */}
          <div className="flex items-center justify-between mt-8 pt-6 border-t border-border">
            <button
              type="button" onClick={goBack} disabled={step === 0}
              className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground disabled:opacity-30"
            >
              <ChevronLeft size={16} /> Back
            </button>
            {step < STEPS.length - 1 && (
              <button
                type="button" onClick={goNext} disabled={checking}
                className="inline-flex items-center gap-1 text-sm font-semibold px-7 h-11 btn-navy disabled:opacity-60"
              >
                {checking ? <><Loader2 size={16} className="animate-spin" /> Checking…</> : <>Next <ChevronRight size={16} /></>}
              </button>
            )}
          </div>
        </div>
        </div>
        </div>
        </motion.div>
      </div>
      <Footer />
    </div>
  );
};

export default BecomeVendor;
