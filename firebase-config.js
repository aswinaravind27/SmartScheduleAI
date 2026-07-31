// ==========================================================================
// firebase-config.js
// --------------------------------------------------------------------------
// Initializes Firebase (App, Authentication, Firestore) and exports the
// instances that app.js needs. This is the ONLY file you should have to
// edit before deploying: paste your own project's config below.
//
// Where to get these values:
//   Firebase Console -> Project settings -> General -> "Your apps" -> Web app
//
// Docs: https://firebase.google.com/docs/web/setup
// ==========================================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// --------------------------------------------------------------------------
// 1. Firebase Configuration
// --------------------------------------------------------------------------
const firebaseConfig = {
  apiKey: "AIzaSyDu9Gi19B2-7tE5kkSWd2xryhLXuwK1hsI",
  authDomain: "smartscheduleai.firebaseapp.com",
  projectId: "smartscheduleai",
  storageBucket: "smartscheduleai.firebasestorage.app",
  messagingSenderId: "640633948175",
  appId: "1:640633948175:web:93cb34adfbfc40b306bb7a",
  measurementId: "G-TZV8EY4R00"
};


// --------------------------------------------------------------------------
// 2. Initialize Firebase + services
// --------------------------------------------------------------------------
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// --------------------------------------------------------------------------
// 3. Re-export everything app.js needs, in one place
// --------------------------------------------------------------------------
export {
  app,
  auth,
  db,
  // auth helpers
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
  // firestore helpers
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
};
