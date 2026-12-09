import {
  ChangeEvent,
  FormEvent,
  ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  createUserWithEmailAndPassword,
  browserLocalPersistence,
  browserSessionPersistence,
  getIdTokenResult,
  onIdTokenChanged,
  setPersistence,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "firebase/auth"
import {
  getApplicantDocumentBlob,
  provisionApplicant,
  saveAdmissionSettings,
  saveApplications,
  setFirebaseAccountRole,
  setFirebaseAccountStatus,
  subscribeAccounts,
  subscribeAdmissionSettings,
  subscribeApplications,
  subscribeAuditLogs,
  uploadApplicantDocument,
  writeAuditLog,
  type AdmissionSettings,
} from "./firebaseAdmissions"
import {
  firebaseAuth,
  isFirebaseConfigured,
} from "./firebase"

export type Role = "applicant" | "staff" | "administrator"
type RequirementStatus = "Not Submitted" | "Submitted" | "Under Review" | "Verified" | "Requires Resubmission"

export type Requirement = {
  id: number
  name: string
  detail: string
  status: RequirementStatus
  file?: string
  size?: string
  date?: string
  remark?: string
  category: "General" | "Program-Specific"
  applicablePrograms: string[]
  autoValidated?: boolean
  verifiedBy?: string
  fileUrl?: string
  filePath?: string
}

type Applicant = {
  id: string
  name: string
  initials: string
  program: string
  date: string
  progress: number
  status: "Complete" | "Incomplete" | "For Review" | "Resubmission"
  email: string
}

type NotificationItem = {
  id: number
  date: string
  message: string
  requirement: string
  kind: "submitted" | "verified" | "resubmission" | "status"
  read?: boolean
}

export type ApplicantRecord = Applicant & {
  phone: string
  address: string
  requirements: Requirement[]
  notifications: NotificationItem[]
  ownerUid?: string
}

const ALL_REQUIREMENT_TEMPLATES: Omit<Requirement, "status"> & {
  active: boolean
}[] = [
    {
      id: 1,
      name: "PSA Birth Certificate",
      detail: "PDF, JPG or PNG · Max 5 MB",
      category: "General",
      applicablePrograms: ["All Programs"],
      active: true,
    },
    {
      id: 2,
      name: "Grade 12 Report Card (Form 138)",
      detail: "PDF, JPG or PNG · Max 5 MB",
      category: "General",
      applicablePrograms: ["All Programs"],
      active: true,
    },
    {
      id: 3,
      name: "Certificate of Good Moral Character",
      detail: "PDF, JPG or PNG · Max 5 MB",
      category: "General",
      applicablePrograms: ["All Programs"],
      active: true,
    },
    {
      id: 4,
      name: "2×2 ID Photo",
      detail: "JPG or PNG · Max 5 MB",
      category: "General",
      applicablePrograms: ["All Programs"],
      active: true,
    },
    {
      id: 5,
      name: "Certificate of Enrollment / Graduation",
      detail: "PDF, JPG or PNG · Max 5 MB",
      category: "General",
      applicablePrograms: ["All Programs"],
      active: true,
    },
    {
      id: 6,
      name: "Official Admission Application Form",
      detail: "System-generated form",
      category: "General",
      applicablePrograms: ["All Programs"],
      active: true,
    },
    {
      id: 7,
      name: "IT/CS Diagnostic & Math Evaluation Slip",
      detail: "PDF only · Max 5 MB",
      category: "Program-Specific",
      applicablePrograms: ["BS Information Technology", "BS Computer Science"],
      active: true,
    },
    {
      id: 8,
      name: "Accountancy Qualifying Exam (AQE) Slip",
      detail: "PDF or JPG · Max 5 MB",
      category: "Program-Specific",
      applicablePrograms: ["BS Accountancy"],
      active: true,
    },
    {
      id: 9,
      name: "Medical Health Clearance & Food Handler Certificate",
      detail: "PDF only · Max 5 MB",
      category: "Program-Specific",
      applicablePrograms: ["BS Hospitality Management"],
      active: true,
    },
    {
      id: 10,
      name: "Psychological Aptitude & Interview Form",
      detail: "PDF or JPG · Max 5 MB",
      category: "Program-Specific",
      applicablePrograms: ["BS Psychology"],
      active: true,
    },
  ]

const INITIAL_REQUIREMENTS: Requirement[] = ALL_REQUIREMENT_TEMPLATES.map(
  (t) => ({
    ...t,
    status: "Not Submitted" as RequirementStatus,
  }),
)

const DEFAULT_ADMISSION_SETTINGS: AdmissionSettings = {
  academicYear: "2026–2027",
  intakeDeadline: "",
  rules: ALL_REQUIREMENT_TEMPLATES.map((rule) => ({
    ...rule,
    status: "Not Submitted" as RequirementStatus,
  })),
}

const APPLICANTS: Applicant[] = [
  {
    id: "2025-00184",
    name: "Maria Angela Santos",
    initials: "MS",
    program: "BS Information Technology",
    date: "May 21, 2025",
    progress: 67,
    status: "For Review",
    email: "maria.santos@example.com",
  },
  {
    id: "2025-00183",
    name: "Gabriel Reyes",
    initials: "GR",
    program: "BS Accountancy",
    date: "May 21, 2025",
    progress: 100,
    status: "Complete",
    email: "gabriel.reyes@example.com",
  },
  {
    id: "2025-00182",
    name: "Sophia Mendoza",
    initials: "SM",
    program: "BS Psychology",
    date: "May 20, 2025",
    progress: 83,
    status: "Resubmission",
    email: "sophia.mendoza@example.com",
  },
  {
    id: "2025-00181",
    name: "Nathaniel Cruz",
    initials: "NC",
    program: "BS Hospitality Management",
    date: "May 20, 2025",
    progress: 50,
    status: "Incomplete",
    email: "nathaniel.cruz@example.com",
  },
  {
    id: "2025-00180",
    name: "Isabella Garcia",
    initials: "IG",
    program: "BS Business Administration",
    date: "May 19, 2025",
    progress: 100,
    status: "Complete",
    email: "isabella.garcia@example.com",
  },
  {
    id: "2025-00179",
    name: "Rafael Bautista",
    initials: "RB",
    program: "BS Computer Science",
    date: "May 19, 2025",
    progress: 67,
    status: "For Review",
    email: "rafael.bautista@example.com",
  },
]

function submissionProgress(requirements: Requirement[]) {
  return Math.round(
    (requirements.filter((r) => r.status !== "Not Submitted").length /
      requirements.length) *
    100,
  )
}

function verificationProgress(requirements: Requirement[]) {
  return Math.round(
    (requirements.filter((r) => r.status === "Verified").length /
      requirements.length) *
    100,
  )
}

function deriveOverallStatus(requirements: Requirement[]): Applicant["status"] {
  if (requirements.every((r) => r.status === "Verified")) return "Complete"
  if (requirements.some((r) => r.status === "Requires Resubmission"))
    return "Resubmission"
  if (requirements.some((r) => r.status === "Not Submitted"))
    return "Incomplete"
  return "For Review"
}

function createRequirements(index: number): Requirement[] {
  const applicant = APPLICANTS[index]
  const templates = ALL_REQUIREMENT_TEMPLATES.filter(
    (t) =>
      t.applicablePrograms.includes("All Programs") ||
      t.applicablePrograms.includes(applicant.program),
  )

  if (index === 0) {
    return templates.map((t) => {
      if (t.id === 1)
        return {
          ...t,
          status: "Verified",
          file: "PSA_Birth_Certificate.pdf",
          size: "1.8 MB",
          date: "May 18, 2025",
          autoValidated: true,
          verifiedBy: "Ana Villanueva (Staff)",
        }
      if (t.id === 2)
        return {
          ...t,
          status: "Verified",
          file: "Form_138.pdf",
          size: "2.1 MB",
          date: "May 18, 2025",
          autoValidated: true,
          verifiedBy: "Ana Villanueva (Staff)",
        }
      if (t.id === 3)
        return {
          ...t,
          status: "Under Review",
          file: "Good_Moral.jpg",
          size: "1.2 MB",
          date: "May 20, 2025",
          autoValidated: true,
        }
      if (t.id === 4)
        return {
          ...t,
          status: "Requires Resubmission",
          file: "ID_Photo.png",
          size: "840 KB",
          date: "May 20, 2025",
          autoValidated: true,
          remark:
            "Photo is blurred. Please upload a clear copy with a plain white background.",
        }
      if (t.id === 5)
        return { ...t, status: "Not Submitted", autoValidated: false }
      if (t.id === 6)
        return {
          ...t,
          status: "Submitted",
          file: "Application_Form.pdf",
          size: "620 KB",
          date: "May 21, 2025",
          autoValidated: true,
        }
      if (t.id === 7)
        return {
          ...t,
          status: "Verified",
          file: "IT_Diagnostic_Result.pdf",
          size: "1.4 MB",
          date: "May 19, 2025",
          autoValidated: true,
          verifiedBy: "CEIT Department",
        }
      return {
        ...t,
        status: "Not Submitted" as RequirementStatus,
        autoValidated: false,
      }
    })
  }

  if (index === 1) {
    return templates.map((t) => ({
      ...t,
      status: "Verified" as RequirementStatus,
      file: `${t.name.replaceAll(" ", "_")}.pdf`,
      size: "1.2 MB",
      date: "May 19, 2025",
      autoValidated: true,
      verifiedBy: "Paolo Ramirez (Staff)",
    }))
  }

  if (index === 2) {
    return templates.map((t) => ({
      ...t,
      status:
        t.id === 4
          ? "Requires Resubmission" as RequirementStatus
          : t.id === 10
            ? "Under Review" as RequirementStatus
            : "Verified" as RequirementStatus,
      file: `${t.name.replaceAll(" ", "_")}.pdf`,
      size: "1.3 MB",
      date: "May 20, 2025",
      autoValidated: true,
      remark:
        t.id === 4
          ? "The photo background is not plain white. Please upload a corrected image."
          : undefined,
      verifiedBy:
        t.id !== 4 && t.id !== 10 ? "Ana Villanueva (Staff)" : undefined,
    }))
  }

  if (index === 3) {
    return templates.map((t, i) =>
      i < 3
        ? {
          ...t,
          status:
            i === 2
              ? "Under Review" as RequirementStatus
              : "Verified" as RequirementStatus,
          file: `${t.name.replaceAll(" ", "_")}.pdf`,
          size: "1.4 MB",
          date: "May 20, 2025",
          autoValidated: true,
          verifiedBy: i < 2 ? "Ana Villanueva (Staff)" : undefined,
        }
        : {
          ...t,
          status: "Not Submitted" as RequirementStatus,
          autoValidated: false,
        },
    )
  }

  if (index === 4) {
    return templates.map((t) => ({
      ...t,
      status: "Verified" as RequirementStatus,
      file: `${t.name.replaceAll(" ", "_")}.pdf`,
      size: "1.1 MB",
      date: "May 19, 2025",
      autoValidated: true,
      verifiedBy: "Paolo Ramirez (Staff)",
    }))
  }

  return templates.map((t, i) => ({
    ...t,
    status:
      i < 4
        ? i < 2
          ? "Verified" as RequirementStatus
          : "Under Review" as RequirementStatus
        : i === 4
          ? "Not Submitted" as RequirementStatus
          : "Submitted" as RequirementStatus,
    file: i === 4 ? undefined : `${t.name.replaceAll(" ", "_")}.pdf`,
    size: i === 4 ? undefined : "1.2 MB",
    date: i === 4 ? undefined : "May 19, 2025",
    autoValidated: i !== 4,
    verifiedBy: i < 2 ? "Ana Villanueva (Staff)" : undefined,
  }))
}

const INITIAL_RECORDS: ApplicantRecord[] = APPLICANTS.map(
  (applicant, index) => {
    const requirements = createRequirements(index)
    return {
      ...applicant,
      progress: submissionProgress(requirements),
      status: deriveOverallStatus(requirements),
      phone: `+63 917 555 01${84 - index}`,
      address:
        index === 0
          ? "Brgy. Real, Calamba City, Laguna"
          : "Calamba City, Laguna",
      requirements,
      notifications:
        index === 0
          ? [
            {
              id: 1,
              date: "May 21, 2025 · 10:42 AM",
              message: "Your Grade 12 Report Card has been verified.",
              requirement: "Grade 12 Report Card",
              kind: "verified",
            },
            {
              id: 2,
              date: "May 21, 2025 · 9:18 AM",
              message:
                "Your 2×2 ID Photo requires resubmission. See the staff remark.",
              requirement: "2×2 ID Photo",
              kind: "resubmission",
            },
            {
              id: 3,
              date: "May 20, 2025 · 4:36 PM",
              message:
                "Your Certificate of Good Moral Character was submitted for review.",
              requirement: "Certificate of Good Moral Character",
              kind: "submitted",
            },
            {
              id: 4,
              date: "May 19, 2025 · 8:00 AM",
              message: "Your application still has a missing requirement.",
              requirement: "Certificate of Enrollment",
              kind: "status",
              read: true,
            },
          ]
          : [],
    }
  },
)

function refreshRecord(
  record: ApplicantRecord,
  requirements: Requirement[],
  notification?: NotificationItem,
): ApplicantRecord {
  return {
    ...record,
    requirements,
    progress: submissionProgress(requirements),
    status: deriveOverallStatus(requirements),
    notifications: notification
      ? [notification, ...record.notifications]
      : record.notifications,
  }
}

const ICONS: Record<string, ReactNode> = {
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  file: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6M8 13h8M8 17h6" />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" />
    </>
  ),
  chart: (
    <>
      <path d="M3 3v18h18" />
      <path d="m7 16 4-5 4 3 5-7" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="7" r="4" />
      <path d="M5.5 21a6.5 6.5 0 0 1 13 0" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4m0 0L7 9m5-5 5 5" />
      <path d="M4 15v5h16v-5" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3 2.5 20h19z" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  logout: (
    <>
      <path d="M10 17l5-5-5-5M15 12H3" />
      <path d="M14 3h6v18h-6" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </>
  ),
  phone: (
    <path d="M7 3h3l1.5 5-2 1.5a15 15 0 0 0 5 5L16 12l5 2v3c0 2-2 4-4 4C9 20 4 15 3 7c0-2 2-4 4-4z" />
  ),
  filter: <path d="M3 5h18l-7 8v6l-4 2v-8z" />,
  download: (
    <>
      <path d="M12 3v12m0 0 5-5m-5 5-5-5" />
      <path d="M4 19h16" />
    </>
  ),
  camera: (
    <>
      <path d="M8 6l1.5-2h5L16 6h3a2 2 0 0 1 2 2v9H3V8a2 2 0 0 1 2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 4 6v5c0 5 3.4 8.8 8 10 4.6-1.2 8-5 8-10V6z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  printer: (
    <>
      <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" />
    </>
  ),
  rotate: (
    <>
      <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
    </>
  ),
  zoomIn: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4M11 8v6M8 11h6" />
    </>
  ),
  zoomOut: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4M8 11h6" />
    </>
  ),
  arrowRight: <path d="M5 12h14M12 5l7 7-7 7" />,
}

function Icon({ name, size = 19 }: { name: string; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  )
}

function Button({
  children,
  variant = "primary",
  icon,
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger"
  icon?: string
}) {
  return (
    <button className={`button button-${variant} ${className}`} {...props}>
      {icon && <Icon name={icon} size={17} />}
      <span>{children}</span>
    </button>
  )
}

function StatusBadge({ status }: { status: string }) {
  const key = status.toLowerCase().replaceAll(" ", "-")
  return (
    <span className={`status status-${key}`}>
      <span className="status-dot" />
      {status}
    </span>
  )
}

function Progress({
  value,
  compact = false,
}: {
  value: number
  compact?: boolean
}) {
  return (
    <div className={`progress-wrap ${compact ? "compact" : ""}`}>
      <div className="progress-label">
        <span>{compact ? `${value}%` : "Application completeness"}</span>
        {!compact && <strong>{value}%</strong>}
      </div>
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${value}%` }} />
      </div>
    </div>
  )
}

function Seal({ className = "" }: { className?: string }) {
  return (
    <div className={`seal ${className}`}>
      <img
        src="/logoLetran.webp"
        alt="Colegio de San Juan de Letran Calamba Seal"
        className="seal-img"
        loading="eager"
        decoding="sync"
        onError={(e) => {
          e.currentTarget.onerror = null
          e.currentTarget.src =
            "https://www.letran-calamba.edu.ph/static/img-content/logoLetran.webp"
        }}
      />
    </div>
  )
}

function PrivacyModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  if (!open) return null
  return (
    <div className="reminders-modal-backdrop" onMouseDown={onClose}>
      <div
        className="reminders-modal"
        style={{ maxWidth: "640px" }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="reminders-head">
          <div>
            <span className="eyebrow">
              LEGAL COMPLIANCE · REPUBLIC ACT NO. 10173
            </span>
            <h2>Data Privacy Agreement & Consent Statement</h2>
            <p>Colegio de San Juan de Letran Calamba Online Admission System</p>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <Icon name="close" />
          </button>
        </div>
        <div
          style={{
            padding: "22px",
            fontSize: "12px",
            lineHeight: 1.6,
            color: "#2f4a63",
            maxHeight: "60vh",
            overflowY: "auto",
          }}
        >
          <p>
            In compliance with Republic Act No. 10173, otherwise known as the{" "}
            <b>Data Privacy Act of 2012 (DPA)</b>, Colegio de San Juan de Letran
            Calamba is committed to protecting and respecting your personal data
            privacy.
          </p>
          <h4
            style={{
              fontSize: "12px",
              color: "var(--navy)",
              margin: "14px 0 6px",
            }}
          >
            1. Scope of Information Collected
          </h4>
          <p>
            We collect personal information including full name, birth
            certificate (PSA), academic records (Form 138), photographs, contact
            numbers, and parent/guardian details solely for admission
            evaluation, student record initialization, and verification.
          </p>
          <h4
            style={{
              fontSize: "12px",
              color: "var(--navy)",
              margin: "14px 0 6px",
            }}
          >
            2. Use, Storage & Automated Validation
          </h4>
          <p>
            Uploaded documents undergo automated file integrity checks (file
            format, file size, presence) followed by human verification by
            authorized Admissions Personnel. Uploaded documents are stored in
            secure institutional storage and are protected by role-based access
            control.
          </p>
          <h4
            style={{
              fontSize: "12px",
              color: "var(--navy)",
              margin: "14px 0 6px",
            }}
          >
            3. Rights of the Data Subject
          </h4>
          <p>
            Under the DPA, applicants possess the right to be informed, right to
            access, right to rectify inaccuracies in their profile, and right to
            reasonable erasure or blocking upon completion of the admission
            cycle.
          </p>
          <div className="permission-summary" style={{ margin: "16px 0 0" }}>
            <Icon name="shield" />
            <span>
              By proceeding with your application, you explicitly consent to the
              collection, automated validation, and processing of your personal
              information in accordance with this policy.
            </span>
          </div>
        </div>
        <div
          className="drawer-footer"
          style={{ borderTop: "1px solid var(--line)", padding: "14px 22px" }}
        >
          <Button onClick={onClose} icon="check">
            I Understand & Agree
          </Button>
        </div>
      </div>
    </div>
  )
}

function downloadCSV(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.setAttribute("download", filename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function exportCSV(rows: string[][], filename: string) {
  const content = rows
    .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))
    .join("\n")
  downloadCSV(filename, content)
}

function exportApplicantsCSV(records: ApplicantRecord[]) {
  const header = [
    "Applicant ID",
    "Full Name",
    "Program",
    "Submission Date",
    "Completeness (%)",
    "Overall Status",
    "Email",
    "Contact Number",
    "Missing Requirements Count",
  ]
  const rows = records.map((r) => {
    const missing = r.requirements.filter(
      (req) =>
        req.status === "Not Submitted" ||
        req.status === "Requires Resubmission",
    ).length
    return [
      `"${r.id}"`,
      `"${r.name}"`,
      `"${r.program}"`,
      `"${r.date}"`,
      `"${r.progress}%"`,
      `"${r.status}"`,
      `"${r.email}"`,
      `"${r.phone}"`,
      `"${missing}"`,
    ].join(",")
  })
  const csv = [header.join(","), ...rows].join("\r\n")
  downloadCSV(
    `Letran_Calamba_Applicants_${new Date().toISOString().slice(0, 10)}.csv`,
    csv,
  )
}

function exportDeficienciesCSV(records: ApplicantRecord[]) {
  const header = [
    "Document Name",
    "Category",
    "Deficient Count",
    "Total Evaluated",
    "Deficiency Rate (%)",
  ]
  const map = new Map<string, {
    category: string
    missing: number
    total: number
  }>()
  records.forEach((r) => {
    r.requirements.forEach((req) => {
      const current = map.get(req.name) || {
        category: req.category,
        missing: 0,
        total: 0,
      }
      current.total += 1
      if (
        req.status === "Not Submitted" ||
        req.status === "Requires Resubmission"
      ) {
        current.missing += 1
      }
      map.set(req.name, current)
    })
  })
  const rows = Array.from(map.entries()).map(([name, data]) => {
    const rate = Math.round((data.missing / data.total) * 100)
    return [
      `"${name}"`,
      `"${data.category}"`,
      `"${data.missing}"`,
      `"${data.total}"`,
      `"${rate}%"`,
    ].join(",")
  })
  const csv = [header.join(","), ...rows].join("\r\n")
  downloadCSV(
    `Letran_Calamba_Deficiencies_Report_${new Date().toISOString().slice(0, 10)}.csv`,
    csv,
  )
}

function exportAuditLogsCSV(logs: string[][]) {
  const header = ["Date and Time", "Actor", "Action", "Details", "Result"]
  const rows = logs.map((l) =>
    l.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(","),
  )
  const csv = [header.join(","), ...rows].join("\r\n")
  downloadCSV(
    `Letran_Calamba_Audit_Logs_${new Date().toISOString().slice(0, 10)}.csv`,
    csv,
  )
}

type PreviewDocData = {
  name: string
  file?: string
  size?: string
  date?: string
  status?: RequirementStatus
  remark?: string
  verifiedBy?: string
  fileUrl?: string
  category?: "General" | "Program-Specific"
  applicantName?: string
  applicantId?: string
}

function DocumentPreviewModal({
  doc,
  onClose,
  academicYear,
}: {
  doc: PreviewDocData | null
  onClose: () => void
  academicYear: string
}) {
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)

  useEffect(() => {
    setZoom(1)
    setRotation(0)
  }, [doc])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onClose])

  if (!doc) return null

  const handleZoomIn = () => setZoom((z) => Math.min(z + 0.25, 2.5))
  const handleZoomOut = () => setZoom((z) => Math.max(z - 0.25, 0.5))
  const handleRotate = () => setRotation((r) => (r + 90) % 360)
  const handleReset = () => {
    setZoom(1)
    setRotation(0)
  }

  const applicant = doc.applicantName || "Applicant"
  const appId = doc.applicantId || "Application"

  return (
    <div className="doc-preview-backdrop" onMouseDown={onClose}>
      <div
        className="doc-preview-modal"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="doc-preview-head">
          <div>
            <h2>
              <Icon name="file" />
              <span>{doc.name}</span>
            </h2>
            <small style={{ color: "var(--muted)", fontSize: "10px" }}>
              {doc.file || "Document View"} {doc.size ? `· ${doc.size}` : ""}{" "}
              {doc.date ? `· Submitted ${doc.date}` : ""}
            </small>
          </div>
          <div className="doc-preview-toolbar">
            <button
              className="preview-ctrl-btn"
              onClick={handleZoomOut}
              title="Zoom out"
            >
              <Icon name="zoomOut" size={14} />
            </button>
            <span
              style={{
                fontSize: "10px",
                fontWeight: 700,
                minWidth: "40px",
                textAlign: "center",
              }}
            >
              {Math.round(zoom * 100)}%
            </span>
            <button
              className="preview-ctrl-btn"
              onClick={handleZoomIn}
              title="Zoom in"
            >
              <Icon name="zoomIn" size={14} />
            </button>
            <button
              className="preview-ctrl-btn"
              onClick={handleRotate}
              title="Rotate 90 degrees"
            >
              <Icon name="rotate" size={14} />
            </button>
            <button
              className="preview-ctrl-btn"
              onClick={handleReset}
              title="Reset view"
            >
              Reset
            </button>
            <button
              className="icon-button"
              onClick={onClose}
              aria-label="Close preview"
            >
              <Icon name="close" />
            </button>
          </div>
        </div>

        <div className="doc-preview-viewport">
          <div
            className="doc-preview-content"
            style={{
              transform: `scale(${zoom}) rotate(${rotation}deg)`,
            }}
          >
            {doc.fileUrl ? (
              doc.file?.toLowerCase().endsWith(".pdf") ? (
                <div
                  className="mock-doc-sheet"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    alignItems: "center",
                    textAlign: "center",
                  }}
                >
                  <Icon name="file" size={48} />
                  <h3
                    style={{
                      margin: "14px 0 4px",
                      fontSize: "14px",
                      color: "#131b2b",
                    }}
                  >
                    {doc.file}
                  </h3>
                  <p
                    style={{
                      fontSize: "11px",
                      color: "#5b6f84",
                      maxWidth: "300px",
                    }}
                  >
                    Live uploaded PDF file verified by automated check (
                    {doc.size}).
                  </p>
                  <a
                    href={doc.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="button button-primary"
                    style={{ marginTop: "16px" }}
                  >
                    Open Original PDF in New Tab
                  </a>
                </div>
              ) : (
                <img
                  src={doc.fileUrl}
                  alt={doc.name}
                  className="doc-preview-img"
                />
              )
            ) : doc.name.includes("Photo") ? (
              <div
                className="mock-doc-sheet"
                style={{
                  width: "380px",
                  minHeight: "440px",
                  textAlign: "center",
                }}
              >
                <div className="mock-doc-header">
                  <h3>Official 2×2 Admission Photograph</h3>
                  <p>
                    Colegio de San Juan de Letran Calamba · Admission AY
                    {academicYear}
                  </p>
                </div>
                <div className="mock-photo-box">
                  <div className="mock-photo-avatar">
                    {applicant
                      .split(" ")
                      .map((n) => n[0])
                      .slice(0, 2)
                      .join("")}
                  </div>
                  <span className="mock-photo-badge">App #{appId}</span>
                </div>
                <div style={{ marginTop: "12px" }}>
                  <b
                    style={{
                      fontSize: "13px",
                      display: "block",
                      color: "#131b2b",
                    }}
                  >
                    {applicant}
                  </b>
                  <small style={{ color: "#5b6f84", fontSize: "11px" }}>
                    Formal 2×2 specification: Plain white background
                  </small>
                </div>
                <div style={{ marginTop: "18px" }}>
                  <span
                    className={`mock-doc-stamp ${doc.status === "Requires Resubmission"
                        ? "rejected"
                        : doc.status === "Verified"
                          ? ""
                          : "review"
                      }`}
                  >
                    {doc.status || "Under Review"}
                  </span>
                </div>
              </div>
            ) : doc.name.includes("Birth Certificate") ? (
              <div className="mock-doc-sheet">
                <div className="mock-doc-watermark">PSA PHILIPPINES</div>
                <div className="mock-doc-header">
                  <div className="mock-doc-seal">
                    <Seal />
                  </div>
                  <h3>Republic of the Philippines</h3>
                  <p>
                    Philippine Statistics Authority · National Civil Registry
                  </p>
                  <b
                    style={{
                      fontSize: "11px",
                      display: "block",
                      marginTop: "4px",
                      letterSpacing: "0.04em",
                    }}
                  >
                    CERTIFICATE OF LIVE BIRTH
                  </b>
                </div>
                <div className="mock-doc-field">
                  <span>Registry No.:</span>
                  <b>2007-449102-LAGUNA</b>
                </div>
                <div className="mock-doc-field">
                  <span>Child Full Name:</span>
                  <b>{applicant}</b>
                </div>
                <div className="mock-doc-field">
                  <span>Date of Birth:</span>
                  <b>September 14, 2007</b>
                </div>
                <div className="mock-doc-field">
                  <span>Place of Birth:</span>
                  <b>Calamba City, Laguna, Philippines</b>
                </div>
                <div className="mock-doc-field">
                  <span>Citizenship:</span>
                  <b>Filipino</b>
                </div>
                <div className="mock-doc-field">
                  <span>Mother's Maiden Name:</span>
                  <b>Elena Rosales Santos</b>
                </div>
                <div className="mock-doc-field">
                  <span>Father's Name:</span>
                  <b>Rodrigo Mateo Santos</b>
                </div>
                <div className="mock-doc-field">
                  <span>PSA Barcode Security:</span>
                  <b>*PSA-SECPA-992104-V2*</b>
                </div>
                <div
                  style={{
                    marginTop: "24px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-end",
                  }}
                >
                  <div>
                    <small
                      style={{
                        fontSize: "8px",
                        color: "#64748b",
                        display: "block",
                      }}
                    >
                      Civil Registrar General
                    </small>
                    <b style={{ fontSize: "9px" }}>DR. DENNIS S. MAPA</b>
                  </div>
                  <span className="mock-doc-stamp">PSA AUTHENTICATED</span>
                </div>
              </div>
            ) : doc.name.includes("Form 138") ||
              doc.name.includes("Report Card") ? (
              <div className="mock-doc-sheet">
                <div className="mock-doc-watermark">DEPED FORM 138</div>
                <div className="mock-doc-header">
                  <h3>Republic of the Philippines · Department of Education</h3>
                  <p>
                    Senior High School Student Progress Report Card (Form 138)
                  </p>
                  <b
                    style={{
                      fontSize: "10px",
                      display: "block",
                      marginTop: "3px",
                    }}
                  >
                    Learner Reference No. (LRN): 109284729103
                  </b>
                </div>
                <div className="mock-doc-field">
                  <span>Learner Name:</span>
                  <b>{applicant}</b>
                </div>
                <div className="mock-doc-field">
                  <span>Track & Strand:</span>
                  <b>Academic Track · STEM Strand</b>
                </div>
                <div className="mock-doc-field">
                  <span>Grade & Section:</span>
                  <b>Grade 12 - St. Thomas Aquinas</b>
                </div>
                <div className="mock-doc-field">
                  <span>School Year:</span>
                  <b>2024–2025</b>
                </div>

                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    fontSize: "9px",
                    margin: "12px 0",
                  }}
                >
                  <thead>
                    <tr style={{ borderBottom: "1px solid #131b2b" }}>
                      <th style={{ textAlign: "left", padding: "4px 0" }}>
                        Core Subject
                      </th>
                      <th style={{ textAlign: "center", padding: "4px 0" }}>
                        Final Grade
                      </th>
                      <th style={{ textAlign: "right", padding: "4px 0" }}>
                        Remarks
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr style={{ borderBottom: "1px solid #e2eaee" }}>
                      <td style={{ padding: "3px 0" }}>General Mathematics</td>
                      <td style={{ textAlign: "center" }}>94</td>
                      <td
                        style={{
                          textAlign: "right",
                          color: "#2f4a63",
                          fontWeight: 700,
                        }}
                      >
                        Passed
                      </td>
                    </tr>
                    <tr style={{ borderBottom: "1px solid #e2eaee" }}>
                      <td style={{ padding: "3px 0" }}>Oral Communication</td>
                      <td style={{ textAlign: "center" }}>92</td>
                      <td
                        style={{
                          textAlign: "right",
                          color: "#2f4a63",
                          fontWeight: 700,
                        }}
                      >
                        Passed
                      </td>
                    </tr>
                    <tr style={{ borderBottom: "1px solid #e2eaee" }}>
                      <td style={{ padding: "3px 0" }}>
                        Computer Programming 1 & 2
                      </td>
                      <td style={{ textAlign: "center" }}>96</td>
                      <td
                        style={{
                          textAlign: "right",
                          color: "#2f4a63",
                          fontWeight: 700,
                        }}
                      >
                        Passed
                      </td>
                    </tr>
                    <tr style={{ borderBottom: "1px solid #e2eaee" }}>
                      <td style={{ padding: "3px 0" }}>
                        Empowerment Technologies
                      </td>
                      <td style={{ textAlign: "center" }}>95</td>
                      <td
                        style={{
                          textAlign: "right",
                          color: "#2f4a63",
                          fontWeight: 700,
                        }}
                      >
                        Passed
                      </td>
                    </tr>
                    <tr style={{ fontWeight: 800 }}>
                      <td style={{ padding: "4px 0" }}>General Average</td>
                      <td style={{ textAlign: "center" }}>94.25</td>
                      <td style={{ textAlign: "right", color: "#2f4a63" }}>
                        With Honors
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div
                  style={{
                    marginTop: "20px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-end",
                  }}
                >
                  <div>
                    <small style={{ fontSize: "8px", color: "#5b6f84" }}>
                      School Principal
                    </small>
                    <b style={{ fontSize: "9px", display: "block" }}>
                      MRS. CORAZON DELA CRUZ
                    </b>
                  </div>
                  <span
                    className={`mock-doc-stamp ${doc.status === "Verified" ? "" : "review"
                      }`}
                  >
                    {doc.status === "Verified"
                      ? "CERTIFIED TRUE COPY"
                      : "EVALUATION PENDING"}
                  </span>
                </div>
              </div>
            ) : (
              <div className="mock-doc-sheet">
                <div className="mock-doc-header">
                  <div className="mock-doc-seal">
                    <Seal />
                  </div>
                  <h3>Colegio de San Juan de Letran Calamba</h3>
                  <p>Admissions & Registrar Credentials Archive</p>
                  <b
                    style={{
                      fontSize: "11px",
                      display: "block",
                      marginTop: "4px",
                    }}
                  >
                    {doc.name.toUpperCase()}
                  </b>
                </div>
                <div className="mock-doc-field">
                  <span>Document Type:</span>
                  <b>{doc.category || "Admission Credential"}</b>
                </div>
                <div className="mock-doc-field">
                  <span>Applicant:</span>
                  <b>
                    {applicant} ({appId})
                  </b>
                </div>
                <div className="mock-doc-field">
                  <span>File Reference:</span>
                  <b>{doc.file || "credential_upload.pdf"}</b>
                </div>
                <div className="mock-doc-field">
                  <span>Payload Size:</span>
                  <b>{doc.size || "1.8 MB"}</b>
                </div>
                <div className="mock-doc-field">
                  <span>Automated Integrity Check:</span>
                  <b>PASS (Format &amp; Size Compliant)</b>
                </div>
                <div className="mock-doc-field">
                  <span>Verified By:</span>
                  <b>{doc.verifiedBy || "Admissions Evaluation Committee"}</b>
                </div>

                <div
                  style={{
                    padding: "16px",
                    background: "#f6f9fa",
                    borderRadius: "6px",
                    margin: "20px 0",
                    border: "1px solid #e2eaee",
                    fontSize: "10px",
                    color: "#2f4a63",
                    lineHeight: 1.5,
                  }}
                >
                  This credential was received and cryptographically cataloged
                  for the collegiate intake evaluation cycle. Complies with
                  institutional standards and RA 10173 data privacy protocols.
                </div>

                <div
                  style={{
                    marginTop: "24px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <small style={{ fontSize: "8px", color: "#5b6f84" }}>
                    Archival Token: LC-ADM-2025-V2
                  </small>
                  <span className="mock-doc-stamp">
                    {doc.status || "SUBMITTED"}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="doc-preview-meta">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ fontSize: "11px", color: "var(--muted)" }}>
              Current Status:
            </span>
            <StatusBadge status={doc.status || "Submitted"} />
            {doc.verifiedBy && (
              <span className="badge-human">
                <Icon name="check" /> {doc.verifiedBy}
              </span>
            )}
          </div>
          {doc.remark && (
            <div className="doc-preview-remarks">
              <Icon name="alert" />
              <span>
                <b>Staff Remark:</b> {doc.remark}
              </span>
            </div>
          )}
          <div style={{ display: "flex", gap: "8px", marginLeft: "auto" }}>
            {doc.fileUrl ? (
              <a
                href={doc.fileUrl}
                download={doc.file || "document"}
                className="button button-secondary"
              >
                <Icon name="download" size={15} />
                <span>Download File</span>
              </a>
            ) : (
              <Button
                variant="secondary"
                icon="download"
                onClick={() =>
                  downloadCSV(
                    `${(doc.file || doc.name).replaceAll(" ", "_")}.txt`,
                    `Official Document Record: ${doc.name}\nApplicant: ${applicant}\nID: ${appId}\nStatus: ${doc.status}\nDate: ${doc.date || "Not recorded"}`,
                  )
                }
              >
                Download Metadata
              </Button>
            )}
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      </div>
    </div>
  )
}

function PrintSummaryModal({
  open,
  onClose,
  record,
  academicYear,
}: {
  open: boolean
  onClose: () => void
  record: ApplicantRecord
  academicYear: string
}) {
  if (!open) return null

  const handlePrint = () => {
    window.print()
  }

  const requirements = record.requirements

  return (
    <div className="reminders-modal-backdrop no-print" onMouseDown={onClose}>
      <div
        className="print-slip-modal"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="reminders-head no-print">
          <div>
            <span className="eyebrow">
              OFFICIAL ADMISSION DOCUMENT · PRINTABLE SUMMARY
            </span>
            <h2>Application Summary & Verification Slip</h2>
            <p>
              Official record generated for student orientation, enrollment
              initialization, and document archiving.
            </p>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <Icon name="close" />
          </button>
        </div>

        <div className="print-slip-body">
          <div className="print-header-brand">
            <Seal />
            <div>
              <b
                style={{
                  fontSize: "15px",
                  color: "#131b2b",
                  letterSpacing: "0.04em",
                  display: "block",
                }}
              >
                COLEGIO DE SAN JUAN DE LETRAN CALAMBA
              </b>
              <span
                style={{
                  fontSize: "10px",
                  color: "#2f4a63",
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  display: "block",
                }}
              >
                Office of the Registrar & Admissions · AY {academicYear}
              </span>
              <small style={{ fontSize: "9px", color: "#5b6f84" }}>
                Bucal, Calamba City, Laguna, Philippines 4027 · Tel. (049)
                545-5453
              </small>
            </div>
          </div>

          <div style={{ textAlign: "center", marginBottom: "18px" }}>
            <h3
              style={{
                margin: "0 0 4px",
                fontSize: "14px",
                letterSpacing: "0.05em",
                color: "#131b2b",
                textTransform: "uppercase",
              }}
            >
              OFFICIAL ADMISSION APPLICATION & CREDENTIAL VERIFICATION SLIP
            </h3>
            <span style={{ fontSize: "10px", color: "#5b6f84" }}>
              Generated on{" "}
              {new Date().toLocaleDateString("en-US", {
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </span>
          </div>

          <div className="print-meta-grid">
            <div className="print-meta-item">
              <span>Applicant Number</span>
              <b>{record.id}</b>
            </div>
            <div className="print-meta-item">
              <span>Full Name</span>
              <b>{record.name}</b>
            </div>
            <div className="print-meta-item">
              <span>Program Applied</span>
              <b>{record.program}</b>
            </div>
            <div className="print-meta-item">
              <span>Application Status</span>
              <b>
                {record.status} ({record.progress}% Complete)
              </b>
            </div>
            <div className="print-meta-item">
              <span>E-mail Address</span>
              <b>{record.email}</b>
            </div>
            <div className="print-meta-item">
              <span>Contact Number</span>
              <b>{record.phone}</b>
            </div>
            <div className="print-meta-item" style={{ gridColumn: "span 2" }}>
              <span>Home Address</span>
              <b>{record.address}</b>
            </div>
          </div>

          <h4 style={{ fontSize: "12px", margin: "0 0 8px", color: "#131b2b" }}>
            Document Checklist & Verification Audit
          </h4>
          <table className="print-checklist-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Required Document</th>
                <th>Classification</th>
                <th>File Submitted</th>
                <th>Status</th>
                <th>Verified By</th>
              </tr>
            </thead>
            <tbody>
              {requirements.map((req, i) => (
                <tr key={req.id}>
                  <td>{i + 1}</td>
                  <td>
                    <b>{req.name}</b>
                  </td>
                  <td>{req.category}</td>
                  <td>{req.file || "Not Submitted"}</td>
                  <td>
                    <StatusBadge status={req.status} />
                  </td>
                  <td>
                    <small>
                      {req.verifiedBy ||
                        (req.status === "Submitted" ? "Awaiting Staff" : "—")}
                    </small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div
            style={{
              background: "#f6f9fa",
              border: "1px solid #e2eaee",
              borderRadius: "6px",
              padding: "10px 14px",
              fontSize: "9px",
              color: "#5b6f84",
              lineHeight: 1.5,
            }}
          >
            <b>
              Legal Notice (Republic Act No. 10173 · Data Privacy Act of 2012):
            </b>{" "}
            This document contains privileged institutional admissions records.
            All credentials and personal information are processed in compliance
            with national privacy guidelines solely for institutional enrollment
            evaluation.
          </div>

          <div className="print-signature-grid">
            <div className="print-sign-box">
              <div className="print-sign-line" />
              <b>{record.name}</b>
              <small>Applicant Signature over Printed Name</small>
            </div>
            <div className="print-sign-box">
              <div className="print-sign-line" />
              <b>Ana Villanueva / Admissions Committee</b>
              <small>Authorized Admissions Evaluator & Registrar Stamp</small>
            </div>
          </div>
        </div>

        <div className="drawer-footer no-print">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button icon="printer" onClick={handlePrint}>
            Print / Save as PDF
          </Button>
        </div>
      </div>
    </div>
  )
}

function RemindersEngineModal({
  open,
  onClose,
  records,
  applicantId,
  onDispatch,
  admissionSettings,
}: {
  open: boolean
  onClose: () => void
  records: ApplicantRecord[]
  applicantId?: string | null
  onDispatch: (summary: string) => void
  admissionSettings: AdmissionSettings
}) {
  const [targetId, setTargetId] = useState<string>(
    applicantId || "all_incomplete",
  )
  const [channel, setChannel] = useState<"both" | "sms" | "email">("both")
  const [trigger, setTrigger] =
    useState<"missing" | "resubmission" | "deadline">("missing")
  const [previewTab, setPreviewTab] = useState<"sms" | "email">("sms")

  useEffect(() => {
    if (applicantId) setTargetId(applicantId)
  }, [applicantId])

  if (!open) return null

  const targetApplicant = records.find((r) => r.id === targetId)
  const incompleteRecords = records.filter(
    (r) => r.status === "Incomplete" || r.status === "Resubmission",
  )
  const recipients =
    targetId === "all_incomplete"
      ? incompleteRecords
      : targetApplicant
        ? [targetApplicant]
        : []
  const previewApplicant = targetApplicant || recipients[0]
  const primaryName = previewApplicant?.name || "Applicant"
  const primaryAppNo = previewApplicant?.id || "Not assigned"
  const primaryProgram = previewApplicant?.program || "Not selected"
  const primaryPhone = previewApplicant?.phone || "Not available"
  const primaryEmail = previewApplicant?.email || "Not available"

  const missingList = previewApplicant
    ? previewApplicant.requirements.filter(
        (r) =>
          r.status === "Not Submitted" || r.status === "Requires Resubmission",
      )
    : []
  const deadlineLabel = formatIntakeDeadline(
    admissionSettings.intakeDeadline,
  )

  const smsText = `[LETRAN CALAMBA - ADMISSIONS]
Notice for ${primaryName} (App #${primaryAppNo}):
Your application for ${primaryProgram} has ${missingList.length} outstanding requirement(s):
${missingList.map((m, i) => `${i + 1}. ${m.name} [${m.status === "Requires Resubmission" ? "Needs Resubmission" : "Missing"}]`).join("\n")}
Upload before intake deadline: ${deadlineLabel || "to be announced"}.
Portal: admission.letran-calamba.edu.ph
Office: (049) 545-5453`

  const handleSend = () => {
    const summary =
      targetId === "all_incomplete"
        ? `Batch automated ${channel === "both" ? "SMS & E-mail" : channel.toUpperCase()
        } reminders dispatched to ${recipients.length} incomplete applicants.`
        : `Automated ${channel === "both" ? "SMS & E-mail" : channel.toUpperCase()
        } reminder dispatched to ${primaryName} (${primaryPhone}).`
    onDispatch(summary)
    onClose()
  }

  return (
    <div className="reminders-modal-backdrop" onMouseDown={onClose}>
      <div className="reminders-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="reminders-head">
          <div>
            <span className="eyebrow">
              RESEARCH OBJECTIVE 6 · AUTOMATED REMINDERS MODULE
            </span>
            <h2>Automated SMS & E-mail Notification Simulator</h2>
            <p>
              Configured for missing, returned, and deadline alerts before
              intake closes (Section 2.1-6).
            </p>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="reminders-body">
          <div className="reminders-config">
            <label className="field">
              <span>Target Recipient(s)</span>
              <select
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
              >
                <option value="all_incomplete">
                  Batch: All Incomplete & Resubmission Applicants (
                  {incompleteRecords.length} Applicants)
                </option>
                {records.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · {r.id} ({r.program} — {r.status})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Notification Trigger Event</span>
              <select
                value={trigger}
                onChange={(e) => setTrigger(e.target.value as any)}
              >
                <option value="missing">
                  Automated Missing Requirements Check (Daily Scheduled Scan)
                </option>
                <option value="resubmission">
                  Staff Document Rejection (Immediate Resubmission Trigger)
                </option>
                <option value="deadline">
                  Intake Deadline Approaching (
                  {deadlineLabel || "deadline not published"} Warning Alert)
                </option>
              </select>
            </label>
            <div>
              <span
                style={{
                  fontSize: "10px",
                  color: "var(--muted)",
                  display: "block",
                  marginBottom: "6px",
                }}
              >
                Delivery Channels
              </span>
              <div className="channel-selector">
                <div
                  className={`channel-opt ${channel === "both" ? "selected" : ""
                    }`}
                  onClick={() => setChannel("both")}
                >
                  <Icon name="phone" />
                  <Icon name="mail" />
                  <span>Dual: SMS + E-mail</span>
                </div>
                <div
                  className={`channel-opt ${channel === "sms" ? "selected" : ""
                    }`}
                  onClick={() => setChannel("sms")}
                >
                  <Icon name="phone" />
                  <span>SMS Only</span>
                </div>
                <div
                  className={`channel-opt ${channel === "email" ? "selected" : ""
                    }`}
                  onClick={() => setChannel("email")}
                >
                  <Icon name="mail" />
                  <span>E-mail Only</span>
                </div>
              </div>
            </div>
            <div className="permission-summary" style={{ margin: "4px 0 0" }}>
              <Icon name="shield" />
              <span>
                <b>Data Privacy Safeguard (RA 10173):</b> Transmission uses
                masked identifier tokens and institutional encryption. No
                unencrypted document files are sent via SMS.
              </span>
            </div>
            <div style={{ marginTop: "auto", display: "flex", gap: "10px" }}>
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button icon="mail" onClick={handleSend}>
                Dispatch Automated Reminders ({recipients.length})
              </Button>
            </div>
          </div>

          <div className="reminders-preview-pane">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "12px",
              }}
            >
              <span className="eyebrow" style={{ margin: 0 }}>
                LIVE TRANSMISSION PREVIEW
              </span>
              <div className="role-tabs" style={{ margin: 0, padding: "2px" }}>
                <button
                  type="button"
                  className={previewTab === "sms" ? "active" : ""}
                  onClick={() => setPreviewTab("sms")}
                  style={{ padding: "4px 10px", fontSize: "10px" }}
                >
                  <Icon name="phone" />
                  SMS
                </button>
                <button
                  type="button"
                  className={previewTab === "email" ? "active" : ""}
                  onClick={() => setPreviewTab("email")}
                  style={{ padding: "4px 10px", fontSize: "10px" }}
                >
                  <Icon name="mail" />
                  E-mail
                </button>
              </div>
            </div>

            {previewTab === "sms" ? (
              <div className="phone-shell">
                <div className="phone-screen">
                  <div className="phone-header">
                    <span>9:41 AM · Globe Telecom</span>
                    <span>100% [=]</span>
                  </div>
                  <div className="phone-sender">
                    LETRAN-ADMISSIONS
                    <small>{primaryPhone}</small>
                  </div>
                  <div className="sms-bubble">
                    <p style={{ margin: 0, whiteSpace: "pre-line" }}>
                      {smsText}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="email-shell">
                <div className="email-top">
                  <Seal />
                  <div>
                    <b>Colegio de San Juan de Letran Calamba</b>
                    <small
                      style={{
                        display: "block",
                        fontSize: "9px",
                        opacity: 0.8,
                      }}
                    >
                      Admissions & Registrar's Office
                    </small>
                  </div>
                </div>
                <div className="email-content">
                  <h3>Action Required: Complete Your Admission Requirements</h3>
                  <p>
                    Dear <b>{primaryName}</b>,
                  </p>
                  <p>
                    Our automated requirements validation system and admissions
                    office have reviewed your application for{" "}
                    <b>{primaryProgram}</b> (Application #{primaryAppNo}).
                    Please attend to the following document requirements:
                  </p>
                  <ul className="email-req-list">
                    {missingList.map((m, i) => (
                      <li key={i}>
                        <b>{m.name}</b> —{" "}
                        <span
                          style={{
                            color:
                              m.status === "Requires Resubmission"
                                ? "#131b2b"
                                : "#2f4a63",
                            fontWeight: 700,
                          }}
                        >
                          {m.status}
                        </span>
                        {m.remark && (
                          <div
                            style={{
                              fontSize: "9px",
                              color: "#5b6f84",
                              marginTop: "2px",
                            }}
                          >
                            Staff Remark: <em>"{m.remark}"</em>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                  <p>
                    Please log in to your applicant portal and upload your
                    documents before the intake deadline on{" "}
                    <b>{deadlineLabel || "to be announced"}</b>.
                  </p>
                  <a
                    href="#upload"
                    className="email-btn"
                    onClick={(e) => e.preventDefault()}
                  >
                    Upload Outstanding Requirements Now →
                  </a>
                  <p style={{ fontSize: "9px", color: "#5b6f84" }}>
                    If you recently uploaded these documents, please allow 24
                    hours for official staff verification.
                  </p>
                </div>
                <div className="email-footer">
                  In compliance with Republic Act No. 10173 (Data Privacy Act of
                  2012), this transmission contains confidential applicant
                  information intended only for {primaryEmail}. Colegio de San
                  Juan de Letran Calamba, Bucal, Calamba City, Laguna.
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function AppShell({
  role,
  uid,
  userName,
  onLogout,
  records,
  setRecords,
  firebaseMode,
  admissionSettings,
  onSaveAdmissionSettings,
  dataError,
}: {
  role: Role
  uid: string
  userName: string
  onLogout: () => void
  records: ApplicantRecord[]
  setRecords: React.Dispatch<React.SetStateAction<ApplicantRecord[]>>
  firebaseMode: boolean
  admissionSettings: AdmissionSettings
  onSaveAdmissionSettings: (settings: AdmissionSettings) => Promise<void>
  dataError: string
}) {
  const homeByRole: Record<Role, string> = {
    applicant: "Overview",
    staff: "Staff dashboard",
    administrator: "Admin overview",
  }
  const allowedByRole: Record<Role, string[]> = {
    applicant: applicantNav.map((item) => item[0]),
    staff: staffNav.map((item) => item[0]),
    administrator: administratorNav.map((item) => item[0]),
  }
  const [view, setView] = useState(homeByRole[role])
  const [menuOpen, setMenuOpen] = useState(false)
  const [toastMessage, setToastMessage] = useState("")
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false)
  const [printSlipOpen, setPrintSlipOpen] = useState(false)
  const [previewDoc, setPreviewDoc] = useState<PreviewDocData | null>(null)
  const [remindersModal, setRemindersModal] = useState<{
    open: boolean
    applicantId?: string | null
  }>({ open: false, applicantId: null })

  const [auditLogs, setAuditLogs] = useState<string[][]>(() => {
    if (firebaseMode) return []
    try {
      const saved = localStorage.getItem("letran-admission-audit-logs-v2")
      return saved ? JSON.parse(saved) : INITIAL_AUDIT_LOGS
    } catch {
      return INITIAL_AUDIT_LOGS
    }
  })

  useEffect(() => {
    if (firebaseMode) return
    try {
      localStorage.setItem("letran-admission-audit-logs-v2", JSON.stringify(auditLogs))
    } catch (error) {
      setToastMessage(
        error instanceof Error
          ? `Could not save demo audit logs: ${error.message}`
          : "Could not save demo audit logs.",
      )
    }
  }, [auditLogs, firebaseMode])
  useEffect(() => {
    if (!firebaseMode || role === "applicant") return
    return subscribeAuditLogs(
      setAuditLogs,
      (error) => setToastMessage(`Could not load audit logs: ${error.message}`),
    )
  }, [firebaseMode, role])

  const logAuditEvent = (
    actor: string,
    action: string,
    details: string,
    result: "Success" | "Requires Attention" | "Failed" = "Success",
  ) => {
    if (firebaseMode) {
      void writeAuditLog(action, details, result).catch((error: unknown) => {
        setToastMessage(
          error instanceof Error
            ? `Audit event could not be saved: ${error.message}`
            : "Audit event could not be saved.",
        )
      })
      return
    }
    const now = new Date()
    const timeStr = now.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    })
    const dateStr = `Today, ${timeStr}`
    const newEntry = [dateStr, actor, action, details, result]
    setAuditLogs((prev) => [newEntry, ...prev])
  }

  const toast = (message: string) => {
    setToastMessage(message)
    window.setTimeout(() => setToastMessage(""), 3500)
  }
  const applicantRecord = records[0]
  const uploadFile = (
    file: File,
    requirementId: number,
    onProgress: (progress: number) => void,
  ) => {
    if (!firebaseMode || !applicantRecord.ownerUid) {
      throw new Error("The Firebase applicant profile is not available.")
    }
    return uploadApplicantDocument(
      applicantRecord.ownerUid,
      requirementId,
      file,
      onProgress,
    )
  }
  const openDocumentPreview = async (docData: PreviewDocData) => {
    if (!firebaseMode || !docData.filePath) {
      setPreviewDoc(docData)
      return
    }
    try {
      const blob = await getApplicantDocumentBlob(docData.filePath)
      setPreviewDoc({
        ...docData,
        fileUrl: URL.createObjectURL(blob),
      })
    } catch (error) {
      toast(
        error instanceof Error
          ? `Could not open this document: ${error.message}`
          : "Could not open this document.",
      )
    }
  }

  useEffect(
    () => () => {
      if (previewDoc?.fileUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(previewDoc.fileUrl)
      }
    },
    [previewDoc],
  )

  const updateApplicantRequirement = (
    id: number,
    patch: Partial<Requirement>,
  ) => {
    setRecords((list) =>
      list.map((record) => {
        if (record.id !== applicantRecord.id) return record
        const requirements = record.requirements.map((req) =>
          req.id === id ? { ...req, ...patch } : req,
        )
        const changed = requirements.find((req) => req.id === id)!
        const notification: NotificationItem = {
          id: Date.now(),
          date: "Just now",
          message: `${changed.name} was submitted and passed basic file validation. It is waiting for staff review.`,
          requirement: changed.name,
          kind: "submitted",
        }
        const updated = refreshRecord(record, requirements, notification)
        if (updated.status !== record.status)
          updated.notifications = [
            {
              id: Date.now() + 1,
              date: "Just now",
              message: `Your overall application status changed to ${updated.status}.`,
              requirement: "Overall application",
              kind: "status",
            },
            ...updated.notifications,
          ]
        return updated
      }),
    )
    const targetReq = applicantRecord.requirements.find((r) => r.id === id)
    const reqName = targetReq?.name || `Requirement #${id}`
    logAuditEvent(
      `Maria Santos (Applicant #${applicantRecord.id})`,
      "Document submitted",
      `${reqName}${patch.file ? ` (${patch.file})` : ""} uploaded & auto-validated`,
      "Success",
    )
  }

  const markNotificationsRead = () => {
    setRecords((list) =>
      list.map((record) =>
        record.id === applicantRecord.id
          ? {
            ...record,
            notifications: record.notifications.map((n) => ({
              ...n,
              read: true,
            })),
          }
          : record,
      ),
    )
    toast("All notifications marked as read.")
    logAuditEvent(
      `Maria Santos (Applicant #${applicantRecord.id})`,
      "Notifications acknowledged",
      "All unread applicant notifications marked as read",
      "Success",
    )
  }

  const handleDispatchReminders = (summary: string) => {
    setRecords((list) =>
      list.map((record) => {
        if (
          record.status === "Incomplete" ||
          record.status === "Resubmission" ||
          (remindersModal.applicantId &&
            record.id === remindersModal.applicantId)
        ) {
          const notif: NotificationItem = {
            id: Date.now() + Math.random(),
            date: "Just now",
            message:
              "Automated SMS and E-mail reminder dispatched regarding outstanding requirements.",
            requirement: "Admissions Office Automated Notice",
            kind: "resubmission",
          }
          return { ...record, notifications: [notif, ...record.notifications] }
        }
        return record
      }),
    )
    toast(summary)
    logAuditEvent(
      "Ana Villanueva (Admissions Staff)",
      "Automated reminders dispatched",
      summary,
      "Success",
    )
  }

  const content = useMemo(() => {
    if (!allowedByRole[role].includes(view))
      return (
        <AccessDenied
          role={role}
          requested={view}
          goHome={() => setView(homeByRole[role])}
        />
      )
    if (role === "applicant") {
      if (view === "Requirements")
        return (
          <RequirementsView
            record={applicantRecord}
            updateRequirement={updateApplicantRequirement}
            toast={toast}
            onOpenPrivacy={() => setPrivacyModalOpen(true)}
            onPreviewDoc={openDocumentPreview}
            uploadFile={firebaseMode ? uploadFile : undefined}
            firebaseMode={firebaseMode}
            onSaveDraft={() =>
              saveApplications([applicantRecord], role, uid)
            }
          />
        )
      if (view === "My application")
        return (
          <MyApplication
            record={applicantRecord}
            toast={toast}
            onOpenPrintSlip={() => setPrintSlipOpen(true)}
            onLogAudit={logAuditEvent}
          />
        )
      if (view === "Notifications")
        return (
          <Notifications
            items={applicantRecord.notifications}
            onRead={markNotificationsRead}
          />
        )
      return (
        <ApplicantOverview
          record={applicantRecord}
          setView={setView}
          onOpenPrivacy={() => setPrivacyModalOpen(true)}
          onOpenPrintSlip={() => setPrintSlipOpen(true)}
          admissionSettings={admissionSettings}
        />
      )
    }
    if (role === "administrator") {
      if (view === "Account management")
        return (
          <AccountManagement
            toast={toast}
            onLogAudit={logAuditEvent}
            firebaseMode={firebaseMode}
          />
        )
      if (view === "Requirements setup")
        return (
          <RequirementsSetup
            toast={toast}
            onLogAudit={logAuditEvent}
            settings={admissionSettings}
            onSaveSettings={onSaveAdmissionSettings}
          />
        )
      if (view === "Recommendations")
        return <RecommendationsView />
      if (view === "System reports")
        return (
          <ReportsView
            records={records}
            systemWide
            academicYear={admissionSettings.academicYear}
            onOpenReminders={(id) =>
              setRemindersModal({ open: true, applicantId: id })
            }
          />
        )
      if (view === "Audit logs")
        return (
          <AuditLogs
            logs={auditLogs}
            onResetLogs={
              firebaseMode
                ? undefined
                : () => setAuditLogs(INITIAL_AUDIT_LOGS)
            }
          />
        )
      return <AdminOverview setView={setView} />
    }
    if (view === "Applicants")
      return (
        <ApplicantsView
          records={records}
          setRecords={setRecords}
          toast={toast}
          onOpenReminders={(id) =>
            setRemindersModal({ open: true, applicantId: id })
          }
          onPreviewDoc={openDocumentPreview}
          onLogAudit={logAuditEvent}
        />
      )
    if (view === "Document reviews")
      return (
        <ApplicantsView
          records={records}
          setRecords={setRecords}
          reviewOnly
          toast={toast}
          onOpenReminders={(id) =>
            setRemindersModal({ open: true, applicantId: id })
          }
          onPreviewDoc={openDocumentPreview}
          onLogAudit={logAuditEvent}
        />
      )
    if (view === "Monitoring reports")
      return (
        <ReportsView
          records={records}
          academicYear={admissionSettings.academicYear}
          onOpenReminders={(id) =>
            setRemindersModal({ open: true, applicantId: id })
          }
        />
      )
    return (
      <StaffDashboard
        setView={setView}
        records={records}
        academicYear={admissionSettings.academicYear}
        onOpenReminders={(id) =>
          setRemindersModal({ open: true, applicantId: id })
        }
      />
    )
  }, [
    role,
    view,
    records,
    auditLogs,
    applicantRecord,
    firebaseMode,
    admissionSettings,
    onSaveAdmissionSettings,
    setRecords,
    uid,
    toast,
    logAuditEvent,
    updateApplicantRequirement,
    markNotificationsRead,
    handleDispatchReminders,
    openDocumentPreview,
    uploadFile,
  ])

  return (
    <div className="app-shell">
      <Sidebar
        role={role}
        view={view}
        setView={setView}
        open={menuOpen}
        close={() => setMenuOpen(false)}
        onLogout={onLogout}
      />
      <Topbar
        role={role}
        onMenu={() => setMenuOpen(true)}
        userName={role === "applicant" ? applicantRecord.name : userName}
        applicationId={role === "applicant" ? applicantRecord.id : undefined}
        firebaseMode={firebaseMode}
      />
      <main className="main-content">
        {dataError && (
          <div className="login-feedback error" role="alert">
            <Icon name="alert" />
            <span>{dataError}</span>
          </div>
        )}
        {content}
        <footer>
          Online Admission System V2 · Colegio de San Juan de Letran Calamba ·
          Automated Requirements Validation & Monitoring System
        </footer>
      </main>
      {toastMessage && (
        <div className="toast">
          <Icon name="check" />
          <span>{toastMessage}</span>
        </div>
      )}
      <PrivacyModal
        open={privacyModalOpen}
        onClose={() => setPrivacyModalOpen(false)}
      />
      <RemindersEngineModal
        open={remindersModal.open}
        onClose={() => setRemindersModal({ open: false, applicantId: null })}
        records={records}
        applicantId={remindersModal.applicantId}
        onDispatch={handleDispatchReminders}
        admissionSettings={admissionSettings}
      />
      <DocumentPreviewModal
        doc={previewDoc}
        onClose={() => setPreviewDoc(null)}
        academicYear={admissionSettings.academicYear}
      />
      <PrintSummaryModal
        open={printSlipOpen}
        onClose={() => setPrintSlipOpen(false)}
        record={applicantRecord}
        academicYear={admissionSettings.academicYear}
      />

      {role === "applicant" && (
        <nav className="mobile-bottom-nav">
          <button
            type="button"
            className={view === "Overview" ? "active" : ""}
            onClick={() => setView("Overview")}
          >
            <Icon name="grid" size={18} />
            <span>Overview</span>
          </button>
          <button
            type="button"
            className={view === "Requirements" ? "active" : ""}
            onClick={() => setView("Requirements")}
          >
            <Icon name="file" size={18} />
            <span>Checklist</span>
            {applicantRecord.requirements.some(
              (r) =>
                r.status === "Requires Resubmission" ||
                r.status === "Not Submitted",
            ) && (
                <span className="nav-badge">
                  {
                    applicantRecord.requirements.filter(
                      (r) =>
                        r.status === "Requires Resubmission" ||
                        r.status === "Not Submitted",
                    ).length
                  }
                </span>
              )}
          </button>
          <button
            type="button"
            className={view === "Notifications" ? "active" : ""}
            onClick={() => setView("Notifications")}
          >
            <Icon name="bell" size={18} />
            <span>Alerts</span>
            {applicantRecord.notifications.some((n) => !n.read) && (
              <span className="nav-badge">
                {applicantRecord.notifications.filter((n) => !n.read).length}
              </span>
            )}
          </button>
          <button
            type="button"
            className={view === "My application" ? "active" : ""}
            onClick={() => setView("My application")}
          >
            <Icon name="user" size={18} />
            <span>Profile</span>
          </button>
        </nav>
      )}
    </div>
  )
}

function readDemoAdmissionSettings(): AdmissionSettings {
  try {
    const savedRules = localStorage.getItem("letran-admission-demo-rules")
    const parsedRules = savedRules ? JSON.parse(savedRules) : null
    return {
      academicYear:
        localStorage.getItem("letran-admission-year") ||
        DEFAULT_ADMISSION_SETTINGS.academicYear,
      intakeDeadline:
        localStorage.getItem("letran-admission-deadline") || "",
      rules:
        Array.isArray(parsedRules) && parsedRules.length > 0
          ? parsedRules
          : DEFAULT_ADMISSION_SETTINGS.rules,
    }
  } catch {
    return DEFAULT_ADMISSION_SETTINGS
  }
}

function recordsFingerprint(records: ApplicantRecord[]) {
  return JSON.stringify(
    records.map((record) => {
      const { updatedAt: _updatedAt, ...savedRecord } = record as ApplicantRecord & {
        updatedAt?: unknown
      }
      return {
        ...savedRecord,
        requirements: savedRecord.requirements.map(
          ({ fileUrl: _fileUrl, ...requirement }) => requirement,
        ),
      }
    }),
  )
}

function LoadingScreen({ message }: { message: string }) {
  return (
    <main className="auth-loading" role="status">
      <Seal />
      <p>{message}</p>
    </main>
  )
}

export default function App() {
  const [role, setRole] = useState<Role | null>(() => {
    if (isFirebaseConfigured) return null
    const saved = sessionStorage.getItem("letran-admission-active-role")
    return saved === "applicant" || saved === "staff" || saved === "administrator"
      ? saved
      : null
  })
  const [uid, setUid] = useState(() => {
    if (isFirebaseConfigured) return ""
    return sessionStorage.getItem("letran-admission-active-role")
      ? "demo-user"
      : ""
  })
  const [userName, setUserName] = useState("")
  const [authLoading, setAuthLoading] = useState(isFirebaseConfigured)
  const [authError, setAuthError] = useState("")
  const [dataError, setDataError] = useState("")
  const [recordsLoaded, setRecordsLoaded] = useState(!isFirebaseConfigured)
  const [records, setRecords] = useState<ApplicantRecord[]>(() => {
    if (isFirebaseConfigured) return []
    try {
      const saved = localStorage.getItem("letran-admission-demo-records")
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed[0]?.requirements?.[0]?.category) return parsed
      }
      return INITIAL_RECORDS
    } catch {
      return INITIAL_RECORDS
    }
  })
  const [admissionSettings, setAdmissionSettings] =
    useState<AdmissionSettings>(() =>
      isFirebaseConfigured
        ? DEFAULT_ADMISSION_SETTINGS
        : readDemoAdmissionSettings(),
    )
  const lastSyncedRecords = useRef("")
  const lastRemoteRecords = useRef<ApplicantRecord[]>([])

  useEffect(() => {
    if (!isFirebaseConfigured || !firebaseAuth) {
      setAuthLoading(false)
      return
    }

    return onIdTokenChanged(firebaseAuth, async (user) => {
      if (!user) {
        setRole(null)
        setUid("")
        setUserName("")
        setAuthError("")
        setRecords([])
        setRecordsLoaded(false)
        lastRemoteRecords.current = []
        lastSyncedRecords.current = ""
        setAuthLoading(false)
        return
      }

      try {
        const token = await getIdTokenResult(user)
        const claimRole = token.claims.role
        if (
          claimRole === "applicant" ||
          claimRole === "staff" ||
          claimRole === "administrator"
        ) {
          setRole(claimRole)
          setUid(user.uid)
          setUserName(user.displayName || user.email || "")
          setAuthError("")
        } else {
          setRole(null)
          setUid("")
          setAuthError(
            "This account has no admissions role yet. Ask an administrator to provision it.",
          )
        }
      } catch (error) {
        setRole(null)
        setUid("")
        setAuthError(
          error instanceof Error
            ? `Could not verify your account: ${error.message}`
            : "Could not verify your account.",
        )
      } finally {
        setAuthLoading(false)
      }
    })
  }, [])

  useEffect(() => {
    if (!isFirebaseConfigured || !role || !uid) return
    setRecordsLoaded(false)
    setDataError("")
    return subscribeApplications(
      role,
      uid,
      (nextRecords) => {
        lastRemoteRecords.current = nextRecords
        lastSyncedRecords.current = recordsFingerprint(nextRecords)
        setRecords(nextRecords)
        setRecordsLoaded(true)
        setDataError("")
      },
      (error) => {
        setDataError(`Could not load applications: ${error.message}`)
        setRecordsLoaded(false)
      },
    )
  }, [role, uid])

  useEffect(() => {
    if (!isFirebaseConfigured || !role) return
    return subscribeAdmissionSettings(
      DEFAULT_ADMISSION_SETTINGS,
      setAdmissionSettings,
      (error) =>
        setDataError(`Could not load admission settings: ${error.message}`),
    )
  }, [role])

  useEffect(() => {
    if (!isFirebaseConfigured || !role || !uid || !recordsLoaded) return
    const fingerprint = recordsFingerprint(records)
    if (fingerprint === lastSyncedRecords.current) return

    void saveApplications(records, role, uid)
      .then(() => {
        lastSyncedRecords.current = fingerprint
        setDataError("")
      })
      .catch((error: unknown) => {
        setDataError(
          error instanceof Error
            ? `Changes were not saved: ${error.message}`
            : "Changes were not saved.",
        )
        setRecords(lastRemoteRecords.current)
      })
  }, [records, role, uid, recordsLoaded])

  useEffect(() => {
    if (isFirebaseConfigured) return
    try {
      localStorage.setItem(
        "letran-admission-demo-records",
        JSON.stringify(records),
      )
    } catch (error) {
      setDataError(
        error instanceof Error
          ? `Could not save demo records: ${error.message}`
          : "Could not save demo records.",
      )
    }
  }, [records])

  const saveSettings = async (settings: AdmissionSettings) => {
    if (isFirebaseConfigured) {
      await saveAdmissionSettings(settings)
    } else {
      localStorage.setItem("letran-admission-year", settings.academicYear)
      localStorage.setItem(
        "letran-admission-deadline",
        settings.intakeDeadline,
      )
      localStorage.setItem(
        "letran-admission-demo-rules",
        JSON.stringify(settings.rules),
      )
    }
    setAdmissionSettings(settings)
  }

  const logout = async () => {
    if (isFirebaseConfigured && firebaseAuth) {
      await signOut(firebaseAuth)
      return
    }
    sessionStorage.removeItem("letran-admission-active-role")
    setRole(null)
    setUid("")
  }

  if (authLoading) {
    return <LoadingScreen message="Checking your sign-in…" />
  }
  if (isFirebaseConfigured && role && !recordsLoaded) {
    if (dataError) {
      return (
        <main className="auth-loading">
          <h1>Admissions data unavailable</h1>
          <p role="alert">{dataError}</p>
          <Button onClick={() => void logout()}>Sign out</Button>
        </main>
      )
    }
    return (
      <LoadingScreen
        message="Loading your secure admissions workspace…"
      />
    )
  }
  if (
    isFirebaseConfigured &&
    role === "applicant" &&
    recordsLoaded &&
    records.length === 0
  ) {
    return (
      <main className="auth-loading">
        <h1>Application record unavailable</h1>
        <p>
          Your account is signed in, but no application record is linked to it.
          Contact Admissions for help.
        </p>
        <Button onClick={() => void logout()}>Sign out</Button>
      </main>
    )
  }

  return role ? (
    <AppShell
      role={role}
      uid={uid}
      userName={userName}
      onLogout={() => void logout()}
      records={records}
      setRecords={setRecords}
      firebaseMode={isFirebaseConfigured}
      admissionSettings={admissionSettings}
      onSaveAdmissionSettings={saveSettings}
      dataError={dataError}
    />
  ) : (
    <Login
      onLogin={(nextRole) => {
        sessionStorage.setItem("letran-admission-active-role", nextRole)
        setRole(nextRole)
        setUid("demo-user")
      }}
      firebaseEnabled={isFirebaseConfigured}
      authMessage={authError}
    />
  )
}
