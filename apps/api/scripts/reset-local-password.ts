import { createInterface } from "node:readline";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/session.js";

dotenv.config({ path: "../../.env" });

function ask(question: string): Promise<string> {
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => readline.question(question, (answer) => {
    readline.close();
    resolve(answer.trim());
  }));
}

function askSecret(question: string): Promise<string> {
  const input = process.stdin;
  const output = process.stdout;
  if (!input.isTTY || !output.isTTY) {
    throw new Error("Ejecuta este comando desde una terminal interactiva.");
  }

  output.write(question);
  input.setRawMode(true);
  input.resume();

  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error?: Error) => {
      input.off("data", onData);
      input.setRawMode(false);
      output.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: Buffer) => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          finish(new Error("Operación cancelada."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          if (value.length > 0) {
            value = [...value].slice(0, -1).join("");
            output.write("\b \b");
          }
          continue;
        }
        if (character >= " ") {
          value += character;
          output.write("*");
        }
      }
    };
    input.on("data", onData);
  });
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Este comando solo está disponible para desarrollo local.");
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL no está configurada en el .env de la raíz.");
  const databaseUrl = new URL(process.env.DATABASE_URL);
  if (!["localhost", "127.0.0.1", "::1"].includes(databaseUrl.hostname)) {
    throw new Error("El comando solo acepta una base PostgreSQL local.");
  }

  const prisma = new PrismaClient();
  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, email: true, displayName: true },
    });
    if (users.length === 0) throw new Error("No hay cuentas de Momentia en esta base de datos.");

    console.log("Cuentas locales:");
    for (const user of users) console.log(`- ${user.displayName} <${user.email}>`);
    const email = users.length === 1 ? users[0]!.email : (await ask("Correo de la cuenta a restablecer: ")).toLowerCase();
    const user = users.find((candidate) => candidate.email === email);
    if (!user) throw new Error("No se encontró esa cuenta.");

    const password = await askSecret("Nueva contraseña (12 a 128 caracteres): ");
    if (password.length < 12 || password.length > 128) {
      throw new Error("La contraseña debe tener entre 12 y 128 caracteres.");
    }
    const confirmation = await askSecret("Repite la nueva contraseña: ");
    if (password !== confirmation) throw new Error("Las contraseñas no coinciden.");

    const passwordHash = await hashPassword(password);
    await prisma.$transaction(async (transaction) => {
      await transaction.user.update({ where: { id: user.id }, data: { passwordHash } });
      await transaction.session.deleteMany({ where: { userId: user.id } });
      await transaction.passwordResetToken.deleteMany({ where: { userId: user.id } });
    });
    console.log(`Contraseña actualizada para ${user.email}. Ya puedes iniciar sesión con la nueva contraseña.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "No se pudo restablecer la contraseña local.");
  process.exitCode = 1;
});
