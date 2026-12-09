const { applicationDefault, initializeApp } = require("firebase-admin/app")
const { getAuth } = require("firebase-admin/auth")
const { getFirestore, FieldValue } = require("firebase-admin/firestore")

const [emailArgument, roleArgument] = process.argv.slice(2)
const email = emailArgument && emailArgument.toLowerCase()
const role = roleArgument
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT

if (!email || !["applicant", "staff", "administrator"].includes(role) || !projectId) {
  console.error(
    "Usage: GCLOUD_PROJECT=<project-id> node functions/scripts/set-user-role.cjs <email> <applicant|staff|administrator>",
  )
  process.exitCode = 1
} else {
  initializeApp({
    credential: applicationDefault(),
    projectId,
  })

  async function setRole() {
    const auth = getAuth()
    const user = await auth.getUserByEmail(email)
    await auth.setCustomUserClaims(user.uid, {
      ...(user.customClaims || {}),
      role,
    })
    await getFirestore().collection("users").doc(user.uid).set(
      {
        uid: user.uid,
        name: user.displayName || email,
        email,
        role,
        status: user.disabled ? "Suspended" : "Active",
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    )
    console.log(`Assigned ${role} role to ${email}. Have the user sign in again.`)
  }

  setRole().catch((error) => {
    console.error("Could not assign the account role:", error.message)
    process.exitCode = 1
  })
}
