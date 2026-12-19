/** The commit this build was made from. The workflow passes it in; a local build is `dev` and never prompts. */
export const BUILD_ID: string = process.env.NEXT_PUBLIC_BUILD_ID || 'dev';
