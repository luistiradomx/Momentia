export const PASSWORD_RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

export type PasswordResetMessage = {
  email: string;
  resetUrl: string;
};

export interface PasswordRecoveryMailer {
  sendPasswordReset(message: PasswordResetMessage): Promise<void>;
}

export function readPasswordRecoveryMailer(env: NodeJS.ProcessEnv): PasswordRecoveryMailer | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.RESEND_FROM_EMAIL?.trim();
  if (!apiKey && !from) return null;
  if (!apiKey || !from) {
    throw new Error("Configura RESEND_API_KEY y RESEND_FROM_EMAIL juntas para habilitar recuperación de contraseña.");
  }

  return {
    async sendPasswordReset({ email, resetUrl }) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [email],
          subject: "Restablece tu contraseña de Momentia",
          text: `Solicitaste cambiar tu contraseña de Momentia. Abre este enlace antes de una hora: ${resetUrl}\n\nSi no hiciste esta solicitud, ignora este mensaje.`,
          html: `<p>Solicitaste cambiar tu contraseña de Momentia.</p><p><a href="${resetUrl}">Crear una contraseña nueva</a></p><p>El enlace vence en una hora. Si no hiciste esta solicitud, ignora este mensaje.</p>`,
        }),
      });
      if (!response.ok) throw new Error("RESEND_EMAIL_FAILED");
    },
  };
}
