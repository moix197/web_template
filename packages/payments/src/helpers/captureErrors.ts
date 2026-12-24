/**
 * The provider refused a capture: no money moved. Any other error of
 * `capturePayment` leaves the outcome unknown.
 */
export class CaptureRejectedError extends Error {
    constructor(
        message: string,
        /** The buyer can approve the SAME order again with another way to pay. */
        public readonly sameOrderCanRetry: boolean
    ) {
        super(message);
        this.name = "CaptureRejectedError";
    }
}
