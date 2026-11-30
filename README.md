<div align="center">

<a href="https://peonies-web-416644305334.europe-west2.run.app">
  <img src="apps/web/public/icons/peonies-icon.svg" alt="Peonies Logo" width="76" height="76" />
</a>

<h1>Peonies</h1>

<p><strong>Care that stays with you.</strong></p>

<p>
  Connected NHS &amp; HIPAA-aligned consultation capture, Wear OS medication haptics,<br />
  and offline pharmacy safety — powered by Firebase AI Logic hybrid inference.
</p>

<p>
  <a href="https://peonies-web-416644305334.europe-west2.run.app"><img src="https://img.shields.io/badge/Live_App-Cloud_Run_(London)-0c6b68?style=flat-square&logo=googlecloud&logoColor=white" alt="Live App on Cloud Run" /></a>
  <img src="https://img.shields.io/badge/Web-Next.js_15_PWA-0e1b1e?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 15 PWA" />
  <img src="https://img.shields.io/badge/Mobile_%26_Watch-Android_%2B_Wear_OS-334155?style=flat-square&logo=android&logoColor=white" alt="Android and Wear OS" />
  <img src="https://img.shields.io/badge/AI-Firebase_AI_Logic_(Hybrid)-c8325a?style=flat-square&logo=firebase&logoColor=white" alt="Firebase AI Logic" />
  <img src="https://img.shields.io/badge/Privacy-HIPAA_Safe_Harbor-0c6b68?style=flat-square" alt="HIPAA Safe Harbor" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-516468?style=flat-square" alt="Apache 2.0 License" /></a>
</p>

<p>
  <a href="https://peonies-web-416644305334.europe-west2.run.app"><strong>Launch Live App ↗</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#capabilities">Capabilities</a>
  &nbsp;&middot;&nbsp;
  <a href="#how-a-visit-flows">How It Works</a>
  &nbsp;&middot;&nbsp;
  <a href="#privacy-rbac--hybrid-ai">Privacy &amp; HIPAA</a>
  &nbsp;&middot;&nbsp;
  <a href="#quick-start">Quick Start</a>
</p>

<br />

<img src="docs/assets/peonies-hero.jpg" alt="Peonies connected workstation, Android companion, and Wear OS smartwatch" width="100%" />

</div>

<br />

## Why Peonies

Patients leave appointments overwhelmed—forgetting spoken instructions, decoding jargon-heavy clinic letters, risking medication strength mismatches or over-the-counter interactions at the pharmacy, and missing or double-dosing daily tablets. Clinicians, meanwhile, cannot route raw patient audio or identifiable records through consumer wearable clouds or unguarded LLMs.

**Peonies** unites a clinician desktop workstation with the patient's phone and Wear OS watch into a single encrypted, clinician-verified care loop—running local **Gemini Nano** on-device where privacy matters most and **Gemini 3+** in the cloud only on de-identified payloads.

---

## Capabilities

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>1-Click Clinician-to-Device Capture</h3>
      <p>
        Pair a clinician workstation with a patient's online Android phone or Wear OS watch in one click—or via QR handoff. Trigger remote encrypted recording, drop wrist bookmarks on key dosage moments, or upload external wearable clips (e.g. Amazon Bee) safely.
      </p>
    </td>
    <td width="50%" valign="top">
      <h3>2-Stage HIPAA Safe Harbor Firewall</h3>
      <p>
        Every transcript passes through a deterministic 18-identifier &amp; UK NHS Mod-11 scrubber followed by fail-closed on-device <strong>Gemini Nano</strong> verification before cloud synthesis. Audio is encrypted client-side with <strong>AES-256-GCM</strong> prior to upload.
      </p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Offline UK Pharmacy Safety Shield</h3>
      <p>
        Verify dispensed packs at the pharmacy counter with <strong>GS1 DataMatrix 2D</strong> scanning and label OCR. Detects brand-to-generic equivalents, strength or modified-release mismatches, cross-class allergies, and OTC drug interactions—even without signal.
      </p>
    </td>
    <td width="50%" valign="top">
      <h3>Wear OS Haptics &amp; Grounded Voice</h3>
      <p>
        Receive subtle wrist haptic dose reminders with built-in <strong>anti-double-dosing protection</strong>, simplify NHS letters into 7 languages, and ask follow-up voice questions grounded strictly in the clinician's confirmed care plan—guarded by a deterministic <strong>999 / 111</strong> red-flag interceptor.
      </p>
    </td>
  </tr>
</table>

<br />

<div align="center">
  <img src="docs/assets/peonies-companion.jpg" alt="Pharmacy GS1 DataMatrix verification and Wear OS medication companion" width="100%" />
</div>

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>At the Pharmacy Counter</strong><br />
      Scan a medicine box's 2D DataMatrix or label to confirm the exact drug, strength, and release profile against the clinician-approved prescription before leaving the counter.
    </td>
    <td width="50%" valign="top">
      <strong>On the Wrist (Wear OS)</strong><br />
      Capture consultation audio with one tap, bookmark critical instructions, confirm daily doses via haptic nudges, and keep offline ICE emergency details accessible at all times.
    </td>
  </tr>
</table>

---

## How a Visit Flows

| Step | Surface | What Happens |
| :---: | :--- | :--- |
| **01** | **Pair** | Patient signs in with Google on Mobile / Wear OS and broadcasts live presence. Clinician (`@chatpye.com`) clicks **Pair device**; patient accepts to bind `clinicianPatientLinks`. |
| **02** | **Capture** | Clinician starts remote device recording (or records locally / imports an external wearable clip). Audio is encrypted locally via **AES-256-GCM** before reaching Cloud Storage. |
| **03** | **Verify** | Clinician workstation decrypts locally, runs the **2-stage HIPAA Safe Harbor Firewall**, extracts SOAP notes and medications with evidence quotes, and exports **FHIR R4** only on sign-off. |
| **04** | **Protect** | Confirmed care plan syncs live to the patient's Phone and Wear OS watch—activating pharmacy safety rules, multilingual letter simplification, grounded voice Q&A, and haptic schedules. |

<details>
<summary><strong>View System Architecture Diagram</strong></summary>

<br />

```mermaid
flowchart LR
    subgraph Clinician["Clinician Desktop PWA / Web (/clinician)"]
        C_AUTH["Mandatory Login\n(@chatpye.com RBAC)"]
        C_PAIR["1-Click Device Pairing\n(Online Devices + QR)"]
        C_PII["2-Stage HIPAA Safe Harbor Firewall\n(18-ID Regex/Mod-11 + Gemini Nano)"]
        C_AI["Firebase AI Logic Web SDK\n(ONLY_ON_DEVICE / ONLY_IN_CLOUD)"]
        C_FHIR["Confirmed-Only FHIR R4 Export\n(Composition + MedicationRequest + Observation)"]
    end

    subgraph Cloud["Google Cloud & Firebase (BAA-Aligned Core)"]
        AUTH["Firebase Auth\n(Google OAuth + Email/Password)"]
        FS["Cloud Firestore (europe-west2)\nZero-Trust RBAC + Clinician-Patient Links"]
        GCS["Cloud Storage (AES-256-GCM)\nEncrypted Consultation Audio Blobs"]
        GEMINI["Gemini 3.8 Flash / 3.5 Flash-Lite\n& Gemini 3.8 Flash TTS"]
        RUN["Google Cloud Run\n(Next.js 15 PWA — europe-west2)"]
    end

    subgraph Patient["Patient Ecosystem (Mobile Web, Android Phone & Wear OS)"]
        P_AUTH["Mandatory Login\n(Google OAuth / Email)"]
        P_REC["Remote / Solo Audio Capture\n+ AES-256-GCM Encryption"]
        P_PHARM["UK Pharmacy Safety Scanner\n(GS1 DataMatrix + Label OCR + OTC Check)"]
        P_VOICE["Grounded Voice Q&A + Gemini TTS\n+ Deterministic 999/111 Guardrail"]
        P_WATCH["Wear OS Companion (:wear)\nAudioRecord + Haptic Meds + Offline ICE"]
    end

    C_AUTH --> AUTH
    P_AUTH --> AUTH
    C_PAIR <-->|"devicePresence + liveSessions"| FS
    P_WATCH <-->|"Wear Data Layer ChannelClient"| P_REC
    P_REC -->|"AES-256-GCM .enc upload"| GCS
    GCS -->|"Client-side Decrypt"| C_PII
    C_PII -->|"De-identified Only"| C_AI --> GEMINI
    C_AI -->|"Confirmed CarePackage"| FS --> P_VOICE
    C_FHIR --> FS
```

</details>

<details>
<summary><strong>View Live Pairing &amp; Consultation Sequence Diagram</strong></summary>

<br />

```mermaid
sequenceDiagram
    actor Clinician as Clinician (@chatpye.com)
    participant FS as Cloud Firestore
    participant GCS as Cloud Storage (AES-256-GCM)
    actor Patient as Patient (Mobile / Wear OS)

    Patient->>FS: Sign in (Google) -> Publish live devicePresence
    Clinician->>FS: Sign in (@chatpye.com) -> Click "Pair device" -> Pair & Connect
    FS-->>Patient: Real-time push: "Clinician wants to pair"
    Patient->>FS: Tap "Accept & pair" (binds clinicianPatientLinks)
    Clinician->>FS: Click "Start device recording"
    FS-->>Patient: Auto-start encrypted recording (Mobile / Wear OS)
    Patient->>FS: Tap Watch Bookmark during key dosage instruction
    Patient->>GCS: Encrypt audio locally (AES-256-GCM) & upload .enc blob
    Patient->>FS: Update session status = AUDIO_SYNCED
    Clinician->>GCS: Download & decrypt audio locally -> Transcribe
    Clinician->>Clinician: Run 2-Stage HIPAA Safe Harbor Firewall (On-Device Nano)
    Clinician->>Clinician: Synthesize SOAP + Extracted Meds + Verify Evidence Quotes
    Clinician->>FS: Click "Confirm & push" (Unlocks FHIR R4 Bundle)
    FS-->>Patient: Live Care Card + Meds + Pharmacy Rules + Watch Haptics updated
```

</details>

---

## Surfaces & Architecture

| Surface | Path | Stack | Core Responsibilities |
| :--- | :--- | :--- | :--- |
| **Clinician Workstation** | [`apps/web/src/app/clinician`](apps/web/src/app/clinician) | Next.js 15 · React 19 · Tailwind CSS | Patient roster, 1-click pairing drawer, remote recording, HIPAA firewall, SOAP & medication review, FHIR R4 export |
| **Patient Web Companion** | [`apps/web/src/app/companion`](apps/web/src/app/companion) | Next.js 15 PWA · Web Crypto · Web Audio | Live presence & pairing accept, encrypted recording, NHS letter simplifier, pharmacy verifier, grounded voice Q&A |
| **Android Phone App** | [`apps/android/app`](apps/android/app) | Kotlin · Jetpack Compose · Health Connect | Native Firebase AI Logic hybrid client, `AudioTrack` 24 kHz PCM TTS, Wear Data Layer receiver, WorkManager dose reminders |
| **Wear OS Watch App** | [`apps/android/wear`](apps/android/wear) | Compose for Wear OS · `AudioRecord` | Wrist audio capture & bookmarks, haptic medication schedule, anti-double-dose confirmation, offline ICE card |
| **Clinical & Safety Core** | [`packages/contracts`](packages/contracts) & [`apps/android/core`](apps/android/core) | TypeScript (Vitest) · Kotlin (JUnit) | 18-ID HIPAA + NHS Mod-11 scrubber, GS1 DataMatrix pharmacy engine, deterministic 999/111 red-flag guard, FHIR R4 adapter |
| **Zero-Trust Backend** | [`firebase`](firebase) | Firestore · Storage · Auth · Functions | Domain-scoped RBAC rules (`@chatpye.com`), encrypted audio policies, append-only `auditEvents`, security rules tests |

---

## Privacy, RBAC & Hybrid AI

> [!IMPORTANT]
> **Zero PHI Leakage by Design:** Raw audio is encrypted client-side with **AES-256-GCM** before leaving the device. Transcripts are de-identified locally under **HIPAA Safe Harbor (45 CFR § 164.514(b)(2))** before cloud inference, and no PHI is sent to consumer wearable clouds, Analytics, or Crashlytics.

### Role-Based Access Control

| Role | Allowed Accounts | Authorized Surfaces | Data Isolation |
| :--- | :--- | :--- | :--- |
| **Clinician** | Verified `@chatpye.com`, `@google.com`, or `@devpost.com` (Google or Email) | `/clinician` + `/companion` | Scoped to own `patients`, `encounters`, and bound `clinicianPatientLinks`. Cannot read unlinked patient records. |
| **Patient** | Any **Google** or **Email/Password** account | `/companion`, Android `:app`, Wear OS `:wear` | Blocked from `/clinician` and `encounters/*`. Reads only `PUBLISHED` `carePackages` bound to their `uid`. |
| **Anonymous** | Disabled (`anonymous: false`) | Blocked everywhere | Mandatory sign-in enforced across UI (`AuthGate`), `firestore.rules`, and `storage.rules`. |

### Firebase AI Logic Hybrid Routing

| Capability | Tier | Inference Mode | Model |
| :--- | :--- | :--- | :--- |
| **HIPAA PHI Firewall (Stage 2)** | On-Device Only (Fail-Closed) | `ONLY_ON_DEVICE` | Gemini Nano |
| **Audio Transcription, SOAP & Med Extraction** | Cloud (De-identified / Encrypted) | `ONLY_IN_CLOUD` | `gemini-3.8-flash` |
| **Letter Simplifier, 7-Language Translation & Voice Q&A** | Hybrid (Offline-First) | `PREFER_ON_DEVICE` | Gemini Nano → `gemini-3.5-flash-lite` |
| **Natural Spoken Voice Output (24 kHz PCM)** | Cloud Streaming + Offline Fallback | `ResponseModality.AUDIO` | `gemini-3.8-flash-tts` (`Kore`) |

---

## Quick Start

### Web & Desktop PWA

```bash
# 1. Install workspace dependencies
npm install

# 2. Run HIPAA Safe Harbor, Pharmacy Safety, Red-Flag & FHIR unit tests
npm test

# 3. Configure Firebase Web credentials and start Next.js locally
cp apps/web/.env.example apps/web/.env.local
npm run dev:web
```

<details>
<summary><strong>Android Phone &amp; Wear OS Emulators (Zero Hardware Required)</strong></summary>

1. Open `apps/android` in **Android Studio** and add your Firebase `google-services.json` to `apps/android/app/`.
2. Launch a **Pixel Phone AVD** and a **Wear OS Round AVD**, then pair them via **Device Manager → Pair Wearable**.
3. Run `:app` on the Phone Emulator and `:wear` on the Watch Emulator. Sign in with Google to appear live inside the Clinician Workstation's **Pair device** drawer.

</details>

<details>
<summary><strong>Deploy Firebase Rules &amp; Google Cloud Run (europe-west2)</strong></summary>

```bash
# Deploy Auth providers, Firestore rules/indexes, and Cloud Storage rules
npx -y firebase-tools@latest deploy --only auth,firestore,storage

# Build container image via Cloud Build and deploy to Cloud Run
gcloud builds submit --region=europe-west2 --config=cloudbuild.yaml .
gcloud run deploy peonies-web \
  --image=europe-west2-docker.pkg.dev/<PROJECT_ID>/peonies/peonies-web:latest \
  --region=europe-west2 --allow-unauthenticated
```

</details>

<details>
<summary><strong>Repository Layout</strong></summary>

```text
peonies/
├── apps/
│   ├── web/                    # Next.js 15 App Router Desktop PWA & Mobile Web
│   │   ├── src/app/clinician/  # @chatpye.com Clinician Workstation + 1-Click Pair Drawer
│   │   ├── src/app/companion/  # Patient Companion (Live Sync, Voice, Pharmacy, Meds, Watch)
│   │   ├── src/components/     # AuthGate, AuthControl, AudioWaveform, QrMatrix, TopNav
│   │   └── src/lib/            # firebase.ts, hybridAI.ts, hipaaCrypto.ts, careStore.ts
│   └── android/                # Multi-module Kotlin + Jetpack Compose Gradle project
│       ├── core/               # UkPiiFirewall, AesGcmAudioCipher, PharmacySafetyEngine, RedFlagGuard
│       ├── app/                # Android Phone Companion (Firebase AI Logic, Health Connect, Live Sync)
│       └── wear/               # Wear OS Companion (AudioRecord stream, Haptic Meds, Offline ICE)
├── packages/
│   └── contracts/              # Shared TypeScript HIPAA scrubber, clinical extractor,
│                               # GS1 DataMatrix pharmacy verifier, FHIR R4 adapter + Vitest suite
├── firebase/
│   ├── firestore.rules         # Zero-trust @chatpye.com RBAC + clinicianPatientLinks + liveSessions
│   ├── storage.rules           # AES-256-GCM encrypted consultation audio access rules
│   ├── functions/              # Cloud Functions (claim redemption & role assignment)
│   └── tests/                  # Firestore Security Rules Emulator test suite
├── docs/assets/                # Product visuals for documentation
├── Dockerfile                  # Production multi-stage container for Google Cloud Run
├── cloudbuild.yaml             # Cloud Build pipeline targeting europe-west2 Artifact Registry
└── LICENSE                     # Apache 2.0
```

</details>

---

> [!CAUTION]
> **Clinical Safety Notice:** Peonies is a clinician-verified care companion and medication safety aid. It does not autonomously diagnose conditions or alter prescriptions. In a medical emergency, call **999** (UK) or **911** (US).

<div align="center">
  <br />
  <sub>Built with Next.js 15, Android, Wear OS, and Firebase AI Logic &middot; Licensed under <a href="LICENSE">Apache 2.0</a></sub>
</div>
