import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore"
import { httpsCallable } from "firebase/functions"
import {
  getBlob,
  ref,
  uploadBytesResumable,
} from "firebase/storage"
import type { ApplicantRecord, Requirement, Role } from "./App"
import {
  firebaseAuth,
  firebaseFunctions,
  firebaseStorage,
  firestore,
} from "./firebase"

export type AdmissionSettings = {
  academicYear: string
  intakeDeadline: string
  rules: Array<Requirement & { active: boolean }>
}

export type FirebaseAccount = {
  uid: string
  name: string
  email: string
  role: Role
  status: "Active" | "Suspended"
  mfa: boolean
  delegation: string
}

function requireService<T>(service: T | null, serviceName: string): T {
  if (!service) throw new Error(`Firebase ${serviceName} is not configured.`)
  return service
}

export function subscribeApplications(
  role: Role,
  uid: string,
  onData: (records: ApplicantRecord[]) => void,
  onError: (error: Error) => void,
) {
  const db = requireService(firestore, "Firestore")
  const applications = collection(db, "applications")
  const applicationsQuery =
    role === "applicant"
      ? query(applications, where("ownerUid", "==", uid))
      : applications

  return onSnapshot(
    applicationsQuery,
    (snapshot) =>
      onData(snapshot.docs.map((item) => item.data() as ApplicantRecord)),
    onError,
  )
}

function withoutTemporaryUrls(record: ApplicantRecord) {
  return {
    ...record,
    requirements: record.requirements.map(({ fileUrl, ...requirement }) =>
      requirement,
    ),
  }
}

export async function saveApplications(
  records: ApplicantRecord[],
  role: Role,
  uid: string,
) {
  const db = requireService(firestore, "Firestore")
  const allowedRecords =
    role === "applicant"
      ? records.filter((record) => record.ownerUid === uid)
      : records

  if (role === "applicant") {
    const record = allowedRecords[0]
    if (!record) return
    const functions = requireService(firebaseFunctions, "Functions")
    await httpsCallable(functions, "saveApplicantRecord")({
      record: withoutTemporaryUrls(record),
    })
    return
  }

  await Promise.all(
    allowedRecords.map((record) => {
      if (!record.ownerUid) {
        throw new Error(
          `Application ${record.id} is missing its Firebase owner.`,
        )
      }

      return setDoc(
        doc(db, "applications", record.ownerUid),
        {
          ...withoutTemporaryUrls(record),
          ownerUid: record.ownerUid,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      )
    }),
  )
}

export function subscribeAdmissionSettings(
  fallback: AdmissionSettings,
  onData: (settings: AdmissionSettings) => void,
  onError: (error: Error) => void,
) {
  const db = requireService(firestore, "Firestore")
  return onSnapshot(
    doc(db, "system", "admission"),
    (snapshot) =>
      onData(
        snapshot.exists()
          ? { ...fallback, ...snapshot.data() } as AdmissionSettings
          : fallback,
      ),
    onError,
  )
}

export async function saveAdmissionSettings(settings: AdmissionSettings) {
  const db = requireService(firestore, "Firestore")
  await setDoc(doc(db, "system", "admission"), {
    ...settings,
    updatedAt: serverTimestamp(),
  })
}

export function subscribeAuditLogs(
  onData: (logs: string[][]) => void,
  onError: (error: Error) => void,
) {
  const db = requireService(firestore, "Firestore")
  return onSnapshot(
    query(collection(db, "auditLogs"), orderBy("createdAt", "desc")),
    (snapshot) =>
      onData(
        snapshot.docs.map((item) => {
          const entry = item.data()
          const timestamp = entry.createdAt?.toDate?.()
          return [
            timestamp ? timestamp.toLocaleString() : "Pending",
            String(entry.actor || "Unknown user"),
            String(entry.action || ""),
            String(entry.details || ""),
            String(entry.result || "Success"),
          ]
        }),
      ),
    onError,
  )
}

export async function writeAuditLog(
  action: string,
  details: string,
  result: "Success" | "Requires Attention" | "Failed",
) {
  const functions = requireService(firebaseFunctions, "Functions")
  const writeLog = httpsCallable(functions, "writeAuditLog")
  await writeLog({ action, details, result })
}

export function subscribeAccounts(
  onData: (accounts: FirebaseAccount[]) => void,
  onError: (error: Error) => void,
) {
  const db = requireService(firestore, "Firestore")
  return onSnapshot(
    collection(db, "users"),
    (snapshot) =>
      onData(
        snapshot.docs.map((item) => {
          const data = item.data()
          return {
            uid: item.id,
            name: String(data.name || data.email || "Unnamed account"),
            email: String(data.email || ""),
            role: (data.role || "applicant") as Role,
            status: data.status === "Suspended" ? "Suspended" : "Active",
            mfa: false,
            delegation: "",
          }
        }),
      ),
    onError,
  )
}

export async function setFirebaseAccountRole(
  email: string,
  role: Role,
  name = "",
) {
  const functions = requireService(firebaseFunctions, "Functions")
  const assignRole = httpsCallable(functions, "setAccountRole")
  await assignRole({ email, role, name })
}

export async function setFirebaseAccountStatus(
  uid: string,
  status: "Active" | "Suspended",
) {
  const functions = requireService(firebaseFunctions, "Functions")
  const setStatus = httpsCallable(functions, "setAccountStatus")
  await setStatus({ uid, status })
}

export async function provisionApplicant(
  name: string,
  program: string,
) {
  const functions = requireService(firebaseFunctions, "Functions")
  const register = httpsCallable(functions, "registerApplicant")
  await register({ name, program })
}

export function uploadApplicantDocument(
  ownerUid: string,
  requirementId: number,
  file: File,
  onProgress: (progress: number) => void,
) {
  const storage = requireService(firebaseStorage, "Storage")
  const fileRef = ref(
    storage,
    `applications/${ownerUid}/${requirementId}/current`,
  )
  const extension = file.name.split(".").pop()?.toLowerCase()
  const contentType =
    file.type ||
    (extension === "pdf"
      ? "application/pdf"
      : extension === "png"
        ? "image/png"
        : "image/jpeg")
  const upload = uploadBytesResumable(fileRef, file, {
    contentType,
    customMetadata: { originalName: file.name },
  })

  const promise = new Promise<string>((resolve, reject) => {
    upload.on(
      "state_changed",
      (snapshot) =>
        onProgress(
          snapshot.totalBytes === 0
            ? 0
            : Math.round(
                (snapshot.bytesTransferred / snapshot.totalBytes) * 100,
              ),
        ),
      reject,
      () => resolve(upload.snapshot.ref.fullPath),
    )
  })
  return {
    promise,
    cancel: () => upload.cancel(),
  }
}

export async function getApplicantDocumentBlob(filePath: string) {
  const storage = requireService(firebaseStorage, "Storage")
  return getBlob(ref(storage, filePath))
}
