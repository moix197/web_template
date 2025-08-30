import { getSession, signIn } from "next-auth/react";

async function updateSigningCredentials() {
	return await getSession();
	//await signIn("credentials", { redirect: false });
}

export { updateSigningCredentials };
