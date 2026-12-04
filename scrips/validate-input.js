function callbackUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.hash) {
    throw new Error("Callback URL must use HTTPS without credentials or a fragment.");
  }
  return url;
}

function validateCallback(value, expected) {
  const url = callbackUrl(value);
  if (!expected || url.href !== callbackUrl(expected).href) {
    throw new Error("callback_url must match the repository variable PF_BUILD_CALLBACK_URL.");
  }
  return url;
}

if (require.main === module) {
  const env = process.env;
  try {
    const match = /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/.exec(env.GIT_URL || "");
    if (!match || [".", ".."].includes(match[2])) throw new Error("git_url must be a public HTTPS GitHub repository URL.");
    if (!env.APP_ID?.trim()) throw new Error("app_id is required.");
    if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/.test(env.BUILD_ID || "")) throw new Error("build_id must be a valid Docker tag.");
    if (!/^[0-9]{12}$/.test(env.AWS_ACCOUNT_ID || "")) throw new Error("aws_account_id must contain 12 digits.");
    if (!/^[a-z]{2}(?:-[a-z0-9]+)+-[0-9]+$/.test(env.AWS_REGION || "")) throw new Error("Invalid aws_region.");
    if (!/^(?=.{2,256}$)[a-z0-9]+(?:[._/-][a-z0-9]+)*$/.test(env.ECR_REPOSITORY || "")) {
      console.error("ecr_repository must be a valid ECR repository name, for example drifton or pixelforge/drifton.");
      process.exitCode = 1;
    }
    validateCallback(env.CALLBACK_URL, env.EXPECTED_CALLBACK_URL);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { validateCallback };
