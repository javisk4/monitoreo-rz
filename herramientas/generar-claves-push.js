/* =========================================================
   Refrigeración RZ — Genera las claves para las notificaciones push
   Ejecutar UNA vez:  npm.cmd run claves-push

   - Clave pública VAPID  → va en js/config.js (es pública) y en Supabase.
   - Clave privada VAPID  → SOLO en Supabase (Edge Functions → Secrets).
   - Secreto de avisos    → en Supabase (Secrets) y en la tabla avisos_config.
   Nada de esto se guarda en archivos: cópielo de la pantalla.
   ========================================================= */
import { generateKeyPairSync, randomBytes } from "node:crypto";

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pub = publicKey.export({ format: "jwk" });
const priv = privateKey.export({ format: "jwk" });
const b64url = (buf) => Buffer.from(buf).toString("base64url");

// Clave pública en formato "sin comprimir": 0x04 + X + Y (65 bytes)
const publica = b64url(Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, "base64url"), Buffer.from(pub.y, "base64url")]));
const privada = priv.d;
const secreto = b64url(randomBytes(24));

console.log(`
  Claves para las notificaciones push (cópielas ahora; no se guardan)

  1) En Supabase → Edge Functions → Secrets → Add new secret:
       VAPID_PUBLIC_KEY   = ${publica}
       VAPID_PRIVATE_KEY  = ${privada}
       VAPID_SUBJECT      = mailto:SU-CORREO@ejemplo.com
       AVISOS_SECRETO     = ${secreto}

  2) En el SQL Editor (reemplace TU-PROYECTO):
       insert into avisos_config (id, url_funcion, secreto) values
         (1, 'https://TU-PROYECTO.supabase.co/functions/v1/enviar-avisos', '${secreto}')
       on conflict (id) do update set url_funcion = excluded.url_funcion, secreto = excluded.secreto;

  3) Envíe por el chat SOLO la clave pública (va en js/config.js):
       vapidPublicKey: "${publica}"

  La clave PRIVADA y el SECRETO nunca van en el código ni en GitHub.
`);
