const fs = require("node:fs");
const { parseEnv } = require("node:util");
const { seal } = require("./runtime-env");

const [, , input, output] = process.argv;
const stat = fs.lstatSync(input, { throwIfNoEntry: false });
const values = stat?.isFile() ? parseEnv(fs.readFileSync(input, "utf8")) : {};
fs.writeFileSync(output, seal(values, process.env.CALLBACK_SECRET), { mode: 0o600 });
