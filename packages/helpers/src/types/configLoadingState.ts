export type ConfigState =
    | { status: "idle" }
    | { status: "loading" }
    | {
          status: "success";
          data: Record<string, any> | null;
          isNewUser?: boolean;
      }
    | { status: "error"; message: string };
