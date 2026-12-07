import { spawnSync } from "node:child_process";

const npm = process.env.npm_execpath;
if (!npm) throw new Error("Ejecuta este instalador con npm run local.");

const steps = [
  ["Instalando dependencias", ["ci"]],
  ["Preparando el plugin de Figma", ["run", "build"]],
  ["Iniciando la conexión local", ["run", "start"]],
  ["Mostrando el archivo y el código para Figma", ["run", "setup"]],
];

for (const [label, args] of steps) {
  console.log("\n" + label + "…");
  const result = spawnSync(process.execPath, [npm, ...args], {
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
