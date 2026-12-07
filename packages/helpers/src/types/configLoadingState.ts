export type ConfigState =
    | { status: "idle" }
    | { status: "loading" }
    | {
          status: "success";
          data: Record<string, unknown> | null;
          isNewUser?: boolean;
      }
    | { status: "error"; message: string };
