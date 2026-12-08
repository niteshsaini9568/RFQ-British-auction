/** Input rejected by a business rule. Maps to HTTP 400; `errors` lists every problem found. */
export class ValidationError extends Error {
  constructor(errors) {
    super(errors.join('; '));
    this.errors = errors;
    this.status = 400;
  }
}

/** Requested record does not exist. Maps to HTTP 404. */
export class NotFoundError extends Error {
  status = 404;
}
