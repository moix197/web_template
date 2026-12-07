// Minimal typings for the subset of @paypal/checkout-server-sdk used here
// (the package ships no types and has no @types/* counterpart).
declare module "@paypal/checkout-server-sdk" {
    namespace paypal {
        namespace core {
            class PayPalEnvironment {
                constructor(clientId: string, clientSecret: string);
                clientId: string;
                clientSecret: string;
            }
            class LiveEnvironment extends PayPalEnvironment {}
            class SandboxEnvironment extends PayPalEnvironment {}
            class PayPalHttpClient {
                constructor(environment: PayPalEnvironment);
                environment: PayPalEnvironment;
                execute(request: unknown): Promise<{ result: unknown }>;
            }
        }
        namespace orders {
            class OrdersCreateRequest {
                prefer(value: string): void;
                requestBody(body: Record<string, unknown>): void;
            }
            class OrdersGetRequest {
                constructor(orderId: string);
            }
            class OrdersCaptureRequest {
                constructor(orderId: string);
                requestBody(body: Record<string, unknown>): void;
            }
        }
    }
    export = paypal;
}
