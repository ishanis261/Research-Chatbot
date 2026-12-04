type SupabaseAuthError = {
  code?: string;
  message: string;
};

export function getRegistrationErrorMessage(error: SupabaseAuthError): string {
  const code = error.code?.toLowerCase() || '';
  const message = error.message.toLowerCase();

  if (
    code === 'user_already_exists' ||
    message.includes('already registered') ||
    message.includes('already exists')
  ) {
    return 'An account with this email already exists. Please sign in instead.';
  }

  return error.message || 'Registration failed. Please try again.';
}

export function getLoginErrorMessage(error: SupabaseAuthError): string {
  const code = error.code?.toLowerCase() || '';
  const message = error.message.toLowerCase();

  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
    return 'Please verify your email using the confirmation link we sent before signing in. Check your spam folder if you do not see it.';
  }

  if (
    code === 'invalid_credentials' ||
    message.includes('invalid login credentials')
  ) {
    return 'The email or password is incorrect. Please check your details and try again.';
  }

  if (
    ['session_expired', 'token_expired', 'refresh_token_not_found', 'refresh_token_already_used'].includes(code) ||
    message.includes('session expired') ||
    message.includes('token has expired')
  ) {
    return 'Your session has expired. Please sign in again.';
  }

  return error.message || 'Unable to sign in. Please try again.';
}
