export const ALLOWED_TEZU_DOMAIN = 'tezu.ac.in';
export const FOUNDER_ADMIN_NAME = 'Bhuban Bhandari';
export const FOUNDER_ADMIN_EMAIL = 'csbcs26a017@tezu.ac.in';
export const INITIAL_ADMIN_EMAIL = FOUNDER_ADMIN_EMAIL;

export const TEZU_EMAIL_ERROR_MESSAGE =
  'CampusFind is exclusively available to the Tezpur University community. Please register using your official @tezu.ac.in email address.';

const EMAIL_FORMAT_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

export interface TezuEmailValidationResult {
  valid: boolean;
  normalizedEmail: string;
  error?: string;
}

export function validateTezuEmail(rawEmail: unknown): TezuEmailValidationResult {
  if (typeof rawEmail !== 'string') {
    return {
      valid: false,
      normalizedEmail: '',
      error: TEZU_EMAIL_ERROR_MESSAGE,
    };
  }

  const trimmed = rawEmail.trim();
  if (!trimmed || trimmed.length > 254 || !EMAIL_FORMAT_REGEX.test(trimmed)) {
    return {
      valid: false,
      normalizedEmail: '',
      error: TEZU_EMAIL_ERROR_MESSAGE,
    };
  }

  const atParts = trimmed.split('@');
  if (atParts.length !== 2) {
    return {
      valid: false,
      normalizedEmail: '',
      error: TEZU_EMAIL_ERROR_MESSAGE,
    };
  }

  const [localPart, domainPart] = atParts;
  if (!localPart || !domainPart) {
    return {
      valid: false,
      normalizedEmail: '',
      error: TEZU_EMAIL_ERROR_MESSAGE,
    };
  }

  const normalizedDomain = domainPart.toLowerCase();
  if (normalizedDomain !== ALLOWED_TEZU_DOMAIN) {
    return {
      valid: false,
      normalizedEmail: '',
      error: TEZU_EMAIL_ERROR_MESSAGE,
    };
  }

  return {
    valid: true,
    normalizedEmail: `${localPart.toLowerCase()}@${ALLOWED_TEZU_DOMAIN}`,
  };
}
