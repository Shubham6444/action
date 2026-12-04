const fs = require("node:fs");
const path = require("node:path");

const { generate } = require("./production");
const args = process.argv.slice(2);
const ROOT = path.resolve(args.find((arg) => !arg.startsWith("--")) || ".");

const IGNORE = new Set([
  "node_modules",
  ".git",
  ".next",
  ".nuxt",
  ".output",
  "dist",
  "build",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  "vendor",
  "target",
  "obj",
  ".dart_tool",
  ".gradle",
  ".idea",
  ".vscode",
]);

const result = {
  root: ROOT,
  applicationTypes: [],
  frameworks: [],
  languages: [],
  packageManagers: [],
  entryPoints: [],
  buildFiles: [],
  dockerFiles: [],
  applications: [],
  folderStructure: [],
  packageScripts: {},
  warnings: [],
};

function exists(file) {
  return fs.existsSync(path.join(ROOT, file));
}

function read(file) {
  try {
    return fs.readFileSync(path.join(ROOT, file), "utf8");
  } catch {
    return "";
  }
}

function add(list, value) {
  if (value && !list.includes(value)) list.push(value);
}

function walk(dir = ROOT, depth = 0) {
  if (depth > 5) return [];

  let items = [];

  try {
    items = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const output = [];

  for (const item of items) {
    if (
      item.name.startsWith(".") &&
      ![".github", ".devcontainer"].includes(item.name)
    ) {
      continue;
    }

    if (IGNORE.has(item.name)) continue;

    const full = path.join(dir, item.name);
    const relative = path.relative(ROOT, full).split(path.sep).join("/");

    if (item.isDirectory()) {
      output.push(relative + "/");
      output.push(...walk(full, depth + 1));
    } else {
      output.push(relative);
    }
  }

  return output;
}

function detect(files) {
  const has = (file) => files.includes(file);
  const any = (pattern) => files.some((f) => pattern.test(f));

  // Folder structure
  result.folderStructure = files.slice(0, 500);

  // Node.js ecosystem
  if (has("package.json")) {
    add(result.languages, "JavaScript / Node.js");

    let pkg = {};

    try {
      pkg = JSON.parse(read("package.json"));
    } catch {
      result.warnings.push("Invalid package.json");
    }

    const deps = {
      ...pkg.dependencies,
      ...pkg.devDependencies,
    };

    result.packageScripts = pkg.scripts || {};

    if (has("package-lock.json")) add(result.packageManagers, "npm");
    if (has("yarn.lock")) add(result.packageManagers, "Yarn");
    if (has("pnpm-lock.yaml")) add(result.packageManagers, "pnpm");
    if (has("bun.lock") || has("bun.lockb")) add(result.packageManagers, "Bun");

    const frameworks = {
      "Next.js": "next",
      React: "react",
      Vite: "vite",
      Angular: "@angular/core",
      "Vue.js": "vue",
      Nuxt: "nuxt",
      Svelte: "svelte",
      SvelteKit: "@sveltejs/kit",
      Express: "express",
      NestJS: "@nestjs/core",
      Fastify: "fastify",
      Koa: "koa",
      Hono: "hono",
      Astro: "astro",
      Remix: "@remix-run/react",
      "React Router SSR": "@react-router/node",
      Gatsby: "gatsby",
      "Create React App": "react-scripts",
      Electron: "electron",
      "React Native": "react-native",
      Expo: "expo",
      Meteor: "meteor",
      AdonisJS: "@adonisjs/core",
    };

    for (const [name, dependency] of Object.entries(frameworks)) {
      if (deps[dependency]) add(result.frameworks, name);
    }

    if (deps.typescript || has("tsconfig.json")) {
      add(result.languages, "TypeScript");
    }

    if (
      deps.react ||
      deps.vue ||
      deps.svelte ||
      deps["@angular/core"] ||
      deps.next ||
      deps.nuxt ||
      deps.vite ||
      deps.astro
    ) {
      add(result.applicationTypes, "Frontend");
    }

    if (
      deps.express ||
      deps["@nestjs/core"] ||
      deps.fastify ||
      deps.koa ||
      deps.hono
    ) {
      add(result.applicationTypes, "Backend API");
    }

    if (deps.next || deps.nuxt || deps["@remix-run/react"]) {
      add(result.applicationTypes, "Fullstack");
    }

    if (pkg.main) add(result.entryPoints, pkg.main);

    for (const file of [
      "server.js",
      "app.js",
      "index.js",
      "src/index.js",
      "src/main.js",
      "src/main.ts",
      "server.ts",
    ]) {
      if (has(file)) add(result.entryPoints, file);
    }

    add(result.applications, "Node.js application");
  }

  // Python ecosystem
  const pythonFiles = [
    "requirements.txt",
    "requirements-prod.txt",
    "requirements/production.txt",
    "pyproject.toml",
    "Pipfile",
    "setup.py",
    "setup.cfg",
    "manage.py",
    "app.py",
    "main.py",
  ];

  if (pythonFiles.some(has) || any(/\.py$/)) {
    add(result.languages, "Python");
    add(result.applicationTypes, "Python application");

    if (has("requirements.txt")) add(result.packageManagers, "pip");
    if (has("Pipfile")) add(result.packageManagers, "Pipenv");
    if (has("poetry.lock")) add(result.packageManagers, "Poetry");
    if (has("uv.lock")) add(result.packageManagers, "uv");

    let py = files
      .filter((f) => /requirements.*\.txt$/.test(f))
      .map(read)
      .join("\n");

    const config = [read("pyproject.toml"), read("Pipfile"), read("setup.py"), py].join("\n");

    const pythonFrameworks = {
      Django: "django",
      Flask: "flask",
      FastAPI: "fastapi",
      Starlette: "starlette",
      Streamlit: "streamlit",
      Gradio: "gradio",
      Dash: "dash",
      Celery: "celery",
      Tornado: "tornado",
    };

    for (const [name, dependency] of Object.entries(pythonFrameworks)) {
      const declaration = new RegExp("(^|[^\\w.-])" + dependency + "(?=$|[^\\w.-])", "i");
      const pythonImport = new RegExp("^\\s*(?:from|import)\\s+" + dependency + "\\b", "m");
      if (declaration.test(config) || ["app.py", "main.py", "server.py", "wsgi.py", "asgi.py"]
        .some((file) => has(file) && pythonImport.test(read(file))) ||
        (dependency === "django" && has("manage.py"))) {
        add(result.frameworks, name);
      }
    }

    for (const file of ["manage.py", "app.py", "main.py"]) {
      if (has(file)) add(result.entryPoints, file);
    }

    add(result.applications, "Python application");
  }

  // PHP ecosystem
  if (has("composer.json") || any(/\.php$/)) {
    add(result.languages, "PHP");
    add(result.applicationTypes, "PHP application");

    if (has("composer.lock")) add(result.packageManagers, "Composer");

    const composer = read("composer.json");

    if (composer.includes("laravel/framework"))
      add(result.frameworks, "Laravel");
    if (composer.includes("symfony/framework-bundle"))
      add(result.frameworks, "Symfony");
    if (has("artisan")) add(result.frameworks, "Laravel");

    add(result.applications, "PHP application");
  }

  // Java ecosystem
  if (
    has("pom.xml") ||
    has("build.gradle") ||
    has("build.gradle.kts") ||
    any(/\.java$/)
  ) {
    add(result.languages, "Java");
    add(result.applicationTypes, "Java application");

    if (has("pom.xml")) add(result.packageManagers, "Maven");
    if (has("build.gradle") || has("build.gradle.kts")) {
      add(result.packageManagers, "Gradle");
    }

    const javaConfig = read("pom.xml") + read("build.gradle") + read("build.gradle.kts");

    if (/spring-boot|org\.springframework\.boot/.test(javaConfig)) {
      add(result.frameworks, "Spring Boot");
    }

    add(result.applications, "Java application");
  }

  // .NET / C#
  if (any(/\.csproj$/) || any(/\.sln$/) || any(/\.cs$/)) {
    add(result.languages, "C# / .NET");
    add(result.applicationTypes, ".NET application");

    if (any(/\.csproj$/)) add(result.packageManagers, "NuGet");

    const cs = files
      .filter((f) => f.endsWith(".csproj"))
      .map(read)
      .join("\n");

    if (cs.includes("Microsoft.NET.Sdk.Web")) {
      add(result.frameworks, "ASP.NET Core");
      add(result.applicationTypes, "Backend API / Web");
    }

    add(result.applications, ".NET application");
  }

  // Go
  if (has("go.mod") || any(/\.go$/)) {
    add(result.languages, "Go");
    add(result.applicationTypes, "Go application");
    add(result.packageManagers, "Go Modules");
    add(result.applications, "Go application");
  }

  // Rust
  if (has("Cargo.toml") || any(/\.rs$/)) {
    add(result.languages, "Rust");
    add(result.applicationTypes, "Rust application");
    add(result.packageManagers, "Cargo");
    add(result.applications, "Rust application");
  }

  // Ruby
  if (has("Gemfile") || any(/\.rb$/)) {
    add(result.languages, "Ruby");
    add(result.applicationTypes, "Ruby application");

    if (has("Gemfile")) add(result.packageManagers, "Bundler");

    const gem = read("Gemfile");

    if (gem.includes("rails")) add(result.frameworks, "Ruby on Rails");
    add(result.applications, "Ruby application");
  }

  // Flutter / Dart
  if (has("pubspec.yaml") || any(/\.dart$/)) {
    add(result.languages, "Dart");
    add(result.frameworks, "Flutter / Dart");

    if (has("pubspec.yaml")) {
      add(result.applicationTypes, "Flutter application");
      add(result.packageManagers, "Pub");
    }
  }

  // Static frontend
  if (has("index.html")) {
    add(result.applicationTypes, "Static Web");
    add(result.languages, "HTML");
  }

  if (any(/\.css$/)) add(result.languages, "CSS");

  // Docker
  if (has("Dockerfile") || any(/\/Dockerfile$/)) {
    add(result.dockerFiles, "Dockerfile");
  }

  if (
    has("docker-compose.yml") ||
    has("docker-compose.yaml") ||
    has("compose.yml") ||
    has("compose.yaml")
  ) {
    add(result.dockerFiles, "Docker Compose");
  }

  if (has("Makefile")) add(result.buildFiles, "Makefile");
  if (has("Jenkinsfile")) add(result.buildFiles, "Jenkinsfile");
  if (has(".github/workflows/")) add(result.buildFiles, "GitHub Actions");

  if (result.applications.length > 1) {
    add(result.applicationTypes, "Monorepo / Multi-application");
  }

  if (result.applicationTypes.length === 0) {
    add(result.applicationTypes, "Unknown / Needs inspection");
  }

  return result;
}

try {
  if (!fs.existsSync(ROOT) || !fs.statSync(ROOT).isDirectory()) {
    throw new Error("Invalid project directory");
  }

  const files = walk();
  detect(files);
  if (!args.includes("--detect-only")) {
    result.production = generate(ROOT, result, files, { buildOnly: args.includes("--build-only") });
  }
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error("Detection failed:", error.message);
  process.exit(1);
}
