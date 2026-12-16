import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

/** Tenant that belongs to another business. This bot must never read or write it. */
export const FORBIDDEN_EMPRESA_IDS = new Set(["7lIWxE2MOyEQGDwZZq6z"]);

function parseServiceAccount(): Record<string, string> | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.project_id) {
      console.error("FIREBASE_SERVICE_ACCOUNT missing project_id");
      return null;
    }
    return parsed;
  } catch {
    console.error("FIREBASE_SERVICE_ACCOUNT is not valid JSON");
    return null;
  }
}

/**
 * Tenant id in the multi-tenant CRM (Oráculo Cultural). Required: there is no default.
 * Returns null (CRM disabled) when unset or when it points to a forbidden tenant.
 */
export function crmEmpresaId(): string | null {
  const v = (process.env.CRM_EMPRESA_ID || "").trim();
  if (!v) return null;
  if (FORBIDDEN_EMPRESA_IDS.has(v)) {
    console.error("CRM_EMPRESA_ID points to a forbidden tenant; CRM disabled");
    return null;
  }
  return v;
}

/** CRM is on only with a service account AND a valid, allowed tenant. */
export function crmConfigured() {
  return Boolean(parseServiceAccount()) && Boolean(crmEmpresaId());
}

export function getDb(): Firestore | null {
  if (!crmEmpresaId()) return null; // never write tenant-less or forbidden-tenant docs
  const cred = parseServiceAccount();
  if (!cred) return null;
  const app: App = getApps().length
    ? getApps()[0]!
    : initializeApp({ credential: cert(cred), projectId: cred.project_id });
  return getFirestore(app);
}
