export interface RazorpaySuccessPayload {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

export interface RazorpayCheckoutConfig {
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency: string;
  orderNumber: string;
  prefill: {
    name: string;
    email: string;
    contact: string;
  };
}

export type RazorpayModalOutcome =
  | { status: "success"; response: RazorpaySuccessPayload }
  | { status: "dismissed" }
  | { status: "failed"; reason: string; paymentId?: string };

interface RazorpayCheckoutInstance {
  on: (
    event: string,
    handler: (payload: {
      error?: { description?: string; reason?: string; metadata?: { payment_id?: string } };
    }) => void
  ) => void;
  open: () => void;
}

type RazorpayConstructor = new (
  options: Record<string, unknown>
) => RazorpayCheckoutInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

let scriptLoadPromise: Promise<void> | null = null;

export const loadRazorpayScript = (): Promise<void> => {
  if (typeof window !== "undefined" && window.Razorpay) {
    return Promise.resolve();
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptLoadPromise = null;
      reject(new Error("Unable to load Razorpay Checkout SDK. Check your internet connection."));
    };
    document.body.appendChild(script);
  });

  return scriptLoadPromise;
};

export const openRazorpayCheckout = async (
  config: RazorpayCheckoutConfig
): Promise<RazorpayModalOutcome> => {
  await loadRazorpayScript();

  const RazorpayCtor = window.Razorpay;
  if (!RazorpayCtor) {
    throw new Error("Razorpay Checkout is unavailable.");
  }

  return new Promise<RazorpayModalOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: RazorpayModalOutcome): void => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    const rzp = new RazorpayCtor({
      key: config.keyId,
      amount: config.amountPaise,
      currency: config.currency || "INR",
      name: "Ishani Collection",
      description: `Order ${config.orderNumber}`,
      order_id: config.orderId,
      prefill: {
        name: config.prefill.name,
        email: config.prefill.email,
        contact: config.prefill.contact,
      },
      theme: {
        color: "#1C1917",
      },
      handler: (response: RazorpaySuccessPayload) => {
        finish({ status: "success", response });
      },
      modal: {
        ondismiss: () => {
          finish({ status: "dismissed" });
        },
      },
    });

    rzp.on("payment.failed", (payload) => {
      finish({
        status: "failed",
        reason:
          payload.error?.description ??
          payload.error?.reason ??
          "Payment failed at Razorpay.",
        paymentId: payload.error?.metadata?.payment_id,
      });
    });

    rzp.open();
  });
};
