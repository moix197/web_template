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

/**
 * The provider does not know this order. For the app that made it that means it
 * was dropped uncaptured; for any other app it says nothing about the money.
 */
export class OrderNotFoundError extends Error {
    constructor(orderId: string) {
        super(`The provider does not know order ${orderId}`);
        this.name = "OrderNotFoundError";
    }
}
