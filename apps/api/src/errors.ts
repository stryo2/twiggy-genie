const STATUS = {
  invalid_input: 400,
  unknown_city: 400,
  unauthorized: 401,
  not_found: 404,
  email_taken: 409,
  profile_incomplete: 409,
  dish_not_allowed: 409,
  restaurant_unavailable: 409,
  other_restaurant_in_cart: 409,
  quantity_limit: 409,
  cart_empty: 409,
  confirmation_invalid: 409,
  confirmation_expired: 409,
  confirmation_used: 409,
  cart_changed: 409,
  high_value_unacknowledged: 409,
  cannot_cancel: 409,
} as const;
export type ErrorCode = keyof typeof STATUS;

/** An error whose message is safe to show to the caller, and says what to do next. */
export class AppError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
  get status() {
    return STATUS[this.code];
  }
}
