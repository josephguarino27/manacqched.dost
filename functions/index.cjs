const { initializeApp } = require("firebase-admin/app")
const { getAuth } = require("firebase-admin/auth")
const { FieldValue, getFirestore } = require("firebase-admin/firestore")
const { getStorage } = require("firebase-admin/storage")
const { HttpsError, onCall } = require("firebase-functions/v2/https")

initializeApp()

const auth = getAuth()
const db = getFirestore()
const programs = new Set([
  "BS Information Technology",
  "BS Computer Science",
  "BS Accountancy",
  "BS Hospitality Management",
  "BS Psychology",
  "BS Business Administration",
])
const roles = new Set(["applicant", "staff", "administrator"])
const requirementTemplates = [
  {
    id: 1,
    name: "PSA Birth Certificate",
    detail: "PDF, JPG or PNG · Max 5 MB",
    category: "General",
    applicablePrograms: ["All Programs"],
  },
  {
    id: 2,
    name: "Grade 12 Report Card (Form 138)",
    detail: "PDF, JPG or PNG · Max 5 MB",
    category: "General",
    applicablePrograms: ["All Programs"],
  },
  {
    id: 3,
    name: "Certificate of Good Moral Character",
    detail: "PDF, JPG or PNG · Max 5 MB",
    category: "General",
    applicablePrograms: ["All Programs"],
  },
  {
    id: 4,
    name: "2×2 ID Photo",
    detail: "JPG or PNG · Max 5 MB",
    category: "General",
    applicablePrograms: ["All Programs"],
  },
  {
    id: 5,
    name: "Certificate of Enrollment / Graduation",
    detail: "PDF, JPG or PNG · Max 5 MB",
    category: "General",
    applicablePrograms: ["All Programs"],
  },
  {
    id: 6,
    name: "Official Admission Application Form",
    detail: "System-generated form",
    category: "General",
    applicablePrograms: ["All Programs"],
  },
  {
    id: 7,
    name: "IT/CS Diagnostic & Math Evaluation Slip",
    detail: "PDF only · Max 5 MB",
    category: "Program-Specific",
    applicablePrograms: ["BS Information Technology", "BS Computer Science"],
  },
  {
    id: 8,
    name: "Accountancy Qualifying Exam (AQE) Slip",
    detail: "PDF or JPG · Max 5 MB",
    category: "Program-Specific",
    applicablePrograms: ["BS Accountancy"],
  },
  {
    id: 9,
    name: "Medical Health Clearance & Food Handler Certificate",
    detail: "PDF only · Max 5 MB",
    category: "Program-Specific",
    applicablePrograms: ["BS Hospitality Management"],
  },
  {
    id: 10,
    name: "Psychological Aptitude & Interview Form",
    detail: "PDF or JPG · Max 5 MB",
    category: "Program-Specific",
    applicablePrograms: ["BS Psychology"],
  },
]

async function requireAdministrator(request) {
  if (!request.auth || request.auth.token.role !== "administrator") {
    throw new HttpsError("permission-denied", "Administrator access is required.")
  }
  const profile = await db.collection("users").doc(request.auth.uid).get()
  if (!profile.exists || profile.data().role !== "administrator" ||
      profile.data().status !== "Active") {
    throw new HttpsError("permission-denied", "Administrator access is required.")
  }
}

function cleanText(value, field, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new HttpsError("invalid-argument", `${field} is invalid.`)
  }
  return value.trim()
}

exports.registerApplicant = onCall({ region: "us-central1" }, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in before registering.")
  }

  const uid = request.auth.uid
  const email = request.auth.token.email
  const name = cleanText(request.data.name, "Name", 120)
  const program = cleanText(request.data.program, "Program", 120)

  if (!email || !programs.has(program)) {
    throw new HttpsError("invalid-argument", "A valid email and program are required.")
  }

  const user = await auth.getUser(uid)
  if (user.customClaims && user.customClaims.role &&
      user.customClaims.role !== "applicant") {
    throw new HttpsError("permission-denied", "This account cannot register as an applicant.")
  }

  const appRef = db.collection("applications").doc(uid)
  const userRef = db.collection("users").doc(uid)
  const existing = await appRef.get()
  if (existing.exists) {
    await auth.setCustomUserClaims(uid, {
      ...(user.customClaims || {}),
      role: "applicant",
    })
    return { role: "applicant" }
  }

  const admissionSettings = await db.collection("system").doc("admission").get()
  const configuredTemplates =
    admissionSettings.exists && Array.isArray(admissionSettings.data().rules)
      ? admissionSettings.data().rules
      : requirementTemplates
  const requirements = configuredTemplates
    .filter((item) => item.active !== false)
    .filter((item) =>
      item.applicablePrograms.includes("All Programs") ||
      item.applicablePrograms.includes(program),
    )
    .map((item) => ({
      ...item,
      status: "Not Submitted",
      autoValidated: false,
    }))

  const batch = db.batch()
  batch.set(userRef, {
    uid,
    name,
    email,
    role: "applicant",
    status: "Active",
    createdAt: FieldValue.serverTimestamp(),
  })
  batch.set(appRef, {
    ownerUid: uid,
    id: `APP-${uid.slice(0, 8).toUpperCase()}`,
    name,
    initials: name
      .split(/\s+/)
      .map((part) => part[0])
      .slice(0, 2)
      .join("")
      .toUpperCase(),
    program,
    date: new Date().toISOString(),
    progress: 0,
    status: "Incomplete",
    email,
    phone: "",
    address: "",
    requirements,
    notifications: [],
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  })
  await batch.commit()
  await auth.setCustomUserClaims(uid, {
    ...(user.customClaims || {}),
    role: "applicant",
  })

  return { role: "applicant" }
})

exports.saveApplicantRecord = onCall(
  { region: "us-central1" },
  async (request) => {
    if (!request.auth || request.auth.token.role !== "applicant") {
      throw new HttpsError("permission-denied", "Applicant access is required.")
    }

    const uid = request.auth.uid
    const profile = await db.collection("users").doc(uid).get()
    if (!profile.exists || profile.data().role !== "applicant" ||
        profile.data().status !== "Active") {
      throw new HttpsError("permission-denied", "Applicant access is required.")
    }
    const incoming = request.data.record
    if (!incoming || incoming.ownerUid !== uid) {
      throw new HttpsError("permission-denied", "You can only update your own application.")
    }

    const appRef = db.collection("applications").doc(uid)
    const snapshot = await appRef.get()
    if (!snapshot.exists) {
      throw new HttpsError("not-found", "The applicant record was not found.")
    }
    const existing = snapshot.data()
    if (incoming.id !== existing.id || incoming.program !== existing.program ||
        incoming.email !== existing.email) {
      throw new HttpsError("permission-denied", "Protected application fields cannot be changed.")
    }
    if (!Array.isArray(incoming.requirements) ||
        incoming.requirements.length !== existing.requirements.length) {
      throw new HttpsError("invalid-argument", "The requirement list is invalid.")
    }

    const bucket = getStorage().bucket()
    const nextRequirements = []
    let submittedRequirementName = ""
    for (const oldRequirement of existing.requirements) {
      const next = incoming.requirements.find((item) => item.id === oldRequirement.id)
      if (!next || next.name !== oldRequirement.name ||
          next.category !== oldRequirement.category ||
          next.detail !== oldRequirement.detail ||
          next.verifiedBy !== oldRequirement.verifiedBy) {
        throw new HttpsError("permission-denied", "Requirement definitions cannot be changed.")
      }

      if (oldRequirement.status === "Verified") {
        if (next.status !== "Verified" ||
            next.filePath !== oldRequirement.filePath ||
            next.file !== oldRequirement.file ||
            next.remark !== oldRequirement.remark) {
          throw new HttpsError("permission-denied", "Verified documents cannot be changed by applicants.")
        }
        nextRequirements.push(oldRequirement)
        continue
      }

      if (!["Not Submitted", "Submitted", "Under Review", "Requires Resubmission"]
        .includes(next.status)) {
        throw new HttpsError("permission-denied", "Applicants cannot verify documents.")
      }
      if (!["Not Submitted", "Submitted", "Under Review", "Requires Resubmission"]
        .includes(oldRequirement.status)) {
        throw new HttpsError("permission-denied", "The document status is invalid.")
      }

      const submitted =
        next.status === "Submitted" &&
        (oldRequirement.status !== "Submitted" ||
          next.filePath !== oldRequirement.filePath)
      let verifiedSize = 0
      if (submitted) {
        const expectedPath = `applications/${uid}/${oldRequirement.id}/current`
        if (next.filePath !== expectedPath) {
          throw new HttpsError("permission-denied", "The uploaded file path is invalid.")
        }
        let metadata
        try {
          ;[metadata] = await bucket.file(expectedPath).getMetadata()
        } catch {
          throw new HttpsError("failed-precondition", "Upload the document before submitting it.")
        }
        const size = Number(metadata.size || 0)
        const contentType = metadata.contentType || ""
        if (size <= 0 || size > 5 * 1024 * 1024 ||
            !["application/pdf", "image/jpeg", "image/png"].includes(contentType)) {
          throw new HttpsError("failed-precondition", "The uploaded document did not pass file validation.")
        }
        verifiedSize = size
        submittedRequirementName = oldRequirement.name
      } else if (next.status !== oldRequirement.status) {
        throw new HttpsError("failed-precondition", "Upload a file before changing its status.")
      }

      nextRequirements.push({
        ...oldRequirement,
        file: submitted ? cleanText(next.file, "File name", 255) : oldRequirement.file,
        size: submitted ? `${(verifiedSize / 1024 / 1024).toFixed(1)} MB` : oldRequirement.size,
        date: submitted ? new Date().toISOString() : oldRequirement.date,
        status: submitted ? "Submitted" : oldRequirement.status,
        filePath: submitted ? next.filePath : oldRequirement.filePath,
        autoValidated: submitted ? true : oldRequirement.autoValidated,
        remark: submitted ? null : oldRequirement.remark,
      })
    }

    const notificationChanges = Array.isArray(incoming.notifications)
      ? incoming.notifications
      : []
    const previousNotifications = existing.notifications || []
    const notificationReadOnly = previousNotifications.every((oldItem) => {
        const nextItem = notificationChanges.find((item) => item.id === oldItem.id)
        if (!nextItem) return false
        const { read: oldRead, ...oldFields } = oldItem
        const { read: nextRead, ...nextFields } = nextItem
        return JSON.stringify(oldFields) === JSON.stringify(nextFields) &&
          (nextRead === undefined || typeof nextRead === "boolean") &&
          (oldRead === nextRead || nextRead === true)
      }) && notificationChanges.length >= previousNotifications.length
    if (!notificationReadOnly) {
      throw new HttpsError("permission-denied", "Notification contents cannot be changed.")
    }

    const requirements = nextRequirements
    const total = requirements.length
    const submittedCount = requirements.filter(
      (item) => item.status !== "Not Submitted",
    ).length
    const verifiedCount = requirements.filter(
      (item) => item.status === "Verified",
    ).length
    const status = requirements.every((item) => item.status === "Verified")
      ? "Complete"
      : requirements.some((item) => item.status === "Requires Resubmission")
        ? "Resubmission"
        : requirements.some((item) => item.status === "Not Submitted")
          ? "Incomplete"
          : "For Review"
    const savedNotifications = previousNotifications.map((oldItem) => {
      const nextItem = notificationChanges.find((item) => item.id === oldItem.id)
      return nextItem && nextItem.read === true
        ? { ...oldItem, read: true }
        : oldItem
    })
    if (submittedRequirementName) {
      savedNotifications.unshift({
        id: Date.now(),
        date: "Just now",
        message: `${submittedRequirementName} was submitted and passed basic file validation. It is waiting for staff review.`,
        requirement: submittedRequirementName,
        kind: "submitted",
      })
    }
    if (status !== existing.status) {
      savedNotifications.unshift({
        id: Date.now() + 1,
        date: "Just now",
        message: `Your overall application status changed to ${status}.`,
        requirement: "Overall application",
        kind: "status",
      })
    }

    await appRef.update({
      phone: typeof incoming.phone === "string" ? incoming.phone.slice(0, 40) : existing.phone,
      address: typeof incoming.address === "string" ? incoming.address.slice(0, 500) : existing.address,
      requirements,
      notifications: savedNotifications,
      progress: total === 0 ? 0 : Math.round((submittedCount / total) * 100),
      status,
      updatedAt: FieldValue.serverTimestamp(),
    })

    return { saved: true, progress: total === 0 ? 0 : Math.round((submittedCount / total) * 100), status, verifiedCount }
  },
)

exports.setAccountRole = onCall({ region: "us-central1" }, async (request) => {
  await requireAdministrator(request)

  const email = cleanText(request.data.email, "Email", 254).toLowerCase()
  const role = request.data.role
  const name = typeof request.data.name === "string"
    ? request.data.name.trim().slice(0, 120)
    : ""
  if (!["staff", "administrator"].includes(role)) {
    throw new HttpsError("invalid-argument", "The requested role is invalid.")
  }

  let user
  try {
    user = await auth.getUserByEmail(email)
  } catch (error) {
    if (error.code === "auth/user-not-found") {
      throw new HttpsError(
        "not-found",
        "Create this email/password user in Firebase Authentication first.",
      )
    }
    throw error
  }

  if (user.uid === request.auth.uid) {
    throw new HttpsError("failed-precondition", "You cannot change your own role.")
  }

  await auth.setCustomUserClaims(user.uid, {
    ...(user.customClaims || {}),
    role,
  })
  await db.collection("users").doc(user.uid).set(
    {
      uid: user.uid,
      name: name || user.displayName || email,
      email,
      role,
      status: user.disabled ? "Suspended" : "Active",
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  )

  return { uid: user.uid, role }
})

exports.setAccountStatus = onCall({ region: "us-central1" }, async (request) => {
  await requireAdministrator(request)

  const uid = cleanText(request.data.uid, "User ID", 128)
  const status = request.data.status
  if (!["Active", "Suspended"].includes(status)) {
    throw new HttpsError("invalid-argument", "The requested status is invalid.")
  }
  if (uid === request.auth.uid) {
    throw new HttpsError("failed-precondition", "You cannot suspend your own account.")
  }

  await auth.updateUser(uid, { disabled: status === "Suspended" })
  await db.collection("users").doc(uid).set(
    { status, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  )
  return { uid, status }
})

exports.writeAuditLog = onCall({ region: "us-central1" }, async (request) => {
  if (!request.auth || !roles.has(request.auth.token.role)) {
    throw new HttpsError("permission-denied", "A provisioned account is required.")
  }
  const profile = await db.collection("users").doc(request.auth.uid).get()
  if (!profile.exists || profile.data().role !== request.auth.token.role ||
      profile.data().status !== "Active") {
    throw new HttpsError("permission-denied", "A provisioned account is required.")
  }

  const action = cleanText(request.data.action, "Action", 120)
  const details = cleanText(request.data.details, "Details", 1000)
  const result = request.data.result
  if (!["Success", "Requires Attention", "Failed"].includes(result)) {
    throw new HttpsError("invalid-argument", "The audit result is invalid.")
  }

  const user = await auth.getUser(request.auth.uid)
  await db.collection("auditLogs").add({
    actor: user.displayName || user.email || request.auth.uid,
    actorUid: request.auth.uid,
    actorRole: request.auth.token.role,
    action,
    details,
    result,
    createdAt: FieldValue.serverTimestamp(),
  })
  return { recorded: true }
})
