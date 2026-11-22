# API de ingesta para los nodos ESP32

Este es el contrato entre el firmware del nodo (ESP32 + sonda DS18B20) y la nube. En Supabase lo implementa la función SQL `ingesta` (`supabase/schema.sql`, sección 5). El servidor local (`servidor/servidor-local.js`) y los dos simuladores (el de la nube y el de la PC) usan exactamente el mismo contrato.

> Esta versión **no** incluye el firmware. Este documento es la referencia para programarlo.

## Resumen

| | |
|---|---|
| **Método y URL** | `POST https://<PROYECTO>.supabase.co/rest/v1/rpc/ingesta` |
| **Autenticación** | Encabezados `apikey: <clave pública del proyecto>` y `X-Device-Token: <token del nodo>` |
| **Formato** | `Content-Type: application/json` |
| **Frecuencia** | Una lectura cada 5 minutos |
| **Respuesta OK** | `200 OK` (el servidor local responde `201`; el nodo debe aceptar ambos) |

## Seguridad

- **Cada nodo tiene su propio token.** El servidor solo guarda su hash SHA-256, en la tabla `dispositivos`.
- **El nodo nunca usa credenciales de usuario** ni la `service_role` key. La clave pública (`apikey`) solo le da acceso a la función `ingesta`. Lo que identifica al nodo es su token. Si alguien saca el token de un nodo, solo puede enviar lecturas de *ese* equipo, y RZ puede revocarlo (`dispositivos.activo = false`) sin afectar a los demás.
- **Siempre HTTPS.** En el ESP32 se usa `WiFiClientSecure` con el certificado raíz del dominio de Supabase.
- **Generar un token:** `supabase/datos-puriscalena.sql` crea uno al azar por nodo. Para agregar un nodo nuevo:
  ```sql
  select encode(extensions.gen_random_bytes(24), 'hex');   -- copie el resultado: es el token
  insert into dispositivos (device_id, equipo_id, token_hash)
  values ('rz-0003', '<uuid del equipo>', encode(extensions.digest('<token>', 'sha256'), 'hex'));
  ```

## Cuerpo de la petición

### Una lectura

```json
{
  "device_id": "rz-0002",
  "ts": 1793581200,
  "temperatura_c": -18.44
}
```

| Campo | Tipo | Obligatorio | Descripción |
|---|---|---|---|
| `device_id` | texto | sí | Identificador del nodo (`dispositivos.device_id`). |
| `ts` | número o texto | recomendado | Hora de la **medición**: segundos epoch UTC (`1793581200`) o ISO 8601 (`"2026-11-02T18:40:00Z"`). Si falta, se usa la hora de llegada. El nodo debe sincronizar su reloj con NTP. |
| `temperatura_c` | número | sí | Grados Celsius, con hasta 2 decimales. Rango aceptado: −50 a 60. |

### Lote (después de un corte de internet)

Si el Wi-Fi o el internet fallan, el nodo **guarda las lecturas en memoria** y las envía juntas al volver la conexión, con su `ts` original. Así el historial queda completo. Mientras tanto, el portal muestra la alarma "Sin datos", que es justamente lo que pasó.

```json
{
  "device_id": "rz-0002",
  "lecturas": [
    { "ts": 1793581200, "temperatura_c": -18.4 },
    { "ts": 1793581500, "temperatura_c": -18.1 },
    { "ts": 1793581800, "temperatura_c": -17.9 }
  ]
}
```

- Máximo 288 lecturas por petición (24 h). Para más tiempo, envíe varios lotes.
- Reenviar es seguro: una lectura con el mismo equipo y la misma `ts` se ignora.

## Ejemplo

En PowerShell:

```powershell
Invoke-RestMethod -Method Post -Uri "https://TU-PROYECTO.supabase.co/rest/v1/rpc/ingesta" `
  -Headers @{ "apikey" = "TU-CLAVE-PUBLICA"; "X-Device-Token" = "TOKEN-DEL-NODO" } `
  -ContentType "application/json" -Body '{"device_id":"rz-0002","temperatura_c":-18.44}'
```

Con curl:

```bash
curl -X POST "https://TU-PROYECTO.supabase.co/rest/v1/rpc/ingesta" \
  -H "Content-Type: application/json" -H "apikey: TU-CLAVE-PUBLICA" -H "X-Device-Token: TOKEN-DEL-NODO" \
  -d '{"device_id":"rz-0002","ts":1793581200,"temperatura_c":-18.44}'
```

El token de cada nodo simulado está en la tabla `simulador` de Supabase (Table Editor).

## Respuestas

| Código | Significado | Qué hace el nodo |
|---|---|---|
| `200` / `201` | Lecturas guardadas. | Borra de su búfer las lecturas enviadas. |
| `400` | JSON inválido, o lote vacío o demasiado grande. | Revisa el firmware; no reintenta igual. |
| `401` | `device_id` desconocido, token incorrecto o nodo desactivado. | No reintenta en bucle; espera 30 min. |
| `422` | Todas las lecturas fueron rechazadas. | Las descarta; revisa la sonda o el reloj. |
| `5xx` / sin respuesta | Falla del servidor o de la red. | Conserva las lecturas y reintenta con espera creciente (1, 2, 4… hasta 5 min). |

Ejemplo de respuesta correcta:

```json
{ "aceptadas": 3, "rechazadas": [], "servidor_ts": 1793581815 }
```

`servidor_ts` es la hora del servidor (segundos epoch). Si el reloj del nodo se desvía más de 1 min, puede corregirse con este valor.

Una lectura se rechaza (va en `rechazadas` con su `motivo`) si:
- `ts` está más de 2 min en el futuro o tiene más de 30 días;
- la temperatura no es un número o está fuera de −50…60 °C. La DS18B20 reporta **−127 °C** cuando está desconectada y **85 °C** al encender: el firmware debe filtrar esos valores antes de enviar.

## Recomendaciones para el firmware (fase siguiente)

- Leer la DS18B20 cada 5 min y promediar 3 lecturas para reducir el ruido.
- Búfer circular en RAM o en LittleFS para al menos 24 h (288 lecturas).
- *Watchdog* de hardware: si el nodo se cuelga, se reinicia solo.
- El servidor da la alarma **«Sin datos» a los 15 min** (3 lecturas perdidas) y la de **temperatura alta tras 15 min** sobre el umbral.
- El router y los nodos van conectados a la UPS. Si la UPS se agota, el silencio dispara "Sin datos" en el servidor, que es el comportamiento esperado.
- Nunca dejar el token en el código fuente versionado: guardarlo en NVS (`Preferences`) al instalar el nodo.
