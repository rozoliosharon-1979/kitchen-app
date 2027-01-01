// Firebase project of the app's owner: sign-in, license codes and the protected app code.
// Paste the "firebaseConfig" object from Firebase console -> Project settings -> Your apps -> Web app.
// These values are public by design (they identify the project); the security is in firestore.rules.
window.FIREBASE_CONFIG = { apiKey: 'AIzaSyB_8qe2IvUiD_fyGTipqgTiqqQ3y7O1_IU', authDomain: 'kitchen-app-ac61c.firebaseapp.com', projectId: 'kitchen-app-ac61c', storageBucket: 'kitchen-app-ac61c.firebasestorage.app', messagingSenderId: '525018887204', appId: '1:525018887204:web:29e4a7fad109446c1314b1' };   // e.g. { apiKey: '...', authDomain: '....firebaseapp.com', projectId: '...', appId: '...' }
// The owner's Google address: only this account sees the admin page (must match firestore.rules)
window.OWNER_EMAIL = 'rozoliosharon@gmail.com';
// The owner's name, shown in the terms of use and copyright notice
window.OWNER_NAME = 'שרון רוזוליו';
// How to contact the owner (shown on the code / blocked screens), e.g. 'וואטסאפ 050-0000000'
window.OWNER_CONTACT = '';
// 'personal': only the owner. 'site': anyone with an approved code (owner approves in admin.html), versions from this site.
// 'licensed': like 'site', but versions are uploaded by the owner to Firebase and sent only to approved users.
window.APP_MODE = 'site';

// The app's name, shown on the sign-in screen (titles and icons are in index.html, manifest.webmanifest, admin.html, terms.html)
window.APP_NAME = 'תכנון נגרות שרון רוזוליו';
