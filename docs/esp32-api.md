# API de ingesta para los nodos ESP32

Contrato entre el firmware del nodo (ESP32 + sonda DS18B20) y la nube. La implementación del servidor está en `supabase/functions/ingesta/index.ts`.

> Esta versión **no** incluye el firmware. Este documento es la referencia para programarlo.

## Resumen

| | |
|---|---|
| **Método y URL** | `POST https://<PROYECTO>.supabase.co/functions/v1/ingesta` |
| **Autenticación** | Encabezado `X-Device-Token: <token del nodo>` |
| **Formato** | `Content-Type: application/json` |
| **Frecuencia** | Una lectura cada 5 minutos |
| **Respuesta OK** | `201 Created` |

## Seguridad

- **Cada nodo tiene su propio token.** El servidor solo guarda su hash SHA-256, en la tabla `dispositivos`.
- **El nodo nunca usa credenciales de usuario**, ni la anon key ni la service_role key. Si alguien saca el token de un nodo, solo puede enviar lecturas de *ese* equipo, y RZ puede revocarlo (`dispositivos.activo = false`) sin afectar a los demás.
- **Siempre HTTPS.** En el ESP32 se usa `WiFiClientSecure` con el certificado raíz del dominio de Supabase.
- **Generar un token:** usa 32 bytes aleatorios en hexadecimal. En PowerShell:
  ```powershell
  -join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
  ```
  y registra su hash:
  ```sql
  insert into dispositivos (device_id, equipo_id, token_hash)
  values ('rz-0001', '<uuid del equipo>', encode(extensions.digest('<token>', 'sha256'), 'hex'));
  ```

## Cuerpo de la petición

### Una lectura

```json
{
  "device_id": "rz-demo-02",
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

Si el Wi-Fi o el internet fallan, el nodo **guarda las lecturas en memoria** y las envía juntas al volver la conexión, con su `ts` original. Así el historial queda completo. Mientras tanto, el portal muestra la alarma "Sin datos", que es justo lo que pasó.

```json
{
  "device_id": "rz-demo-02",
  "lecturas": [
    { "ts": 1793581200, "temperatura_c": -18.4 },
    { "ts": 1793581500, "temperatura_c": -18.1 },
    { "ts": 1793581800, "temperatura_c": -17.9 }
  ]
}
```

- Máximo 288 lecturas por petición (24 h). Para más tiempo, envía varios lotes.
- Reenviar es seguro: una lectura con el mismo equipo y la misma `ts` se ignora.

## Ejemplo con curl

```bash
curl -X POST "https://TU-PROYECTO.supabase.co/functions/v1/ingesta" \
  -H "Content-Type: application/json" \
  -H "X-Device-Token: token-demo-02-cambiar" \
  -d '{"device_id":"rz-demo-02","ts":1793581200,"temperatura_c":-18.44}'
```

En PowerShell:

```powershell
Invoke-RestMethod -Method Post -Uri "https://TU-PROYECTO.supabase.co/functions/v1/ingesta" `
  -Headers @{ "X-Device-Token" = "token-demo-02-cambiar" } -ContentType "application/json" `
  -Body '{"device_id":"rz-demo-02","temperatura_c":-18.44}'
```

## Respuestas

| Código | Significado | Qué hace el nodo |
|---|---|---|
| `201` | Lecturas guardadas. | Borra las lecturas enviadas de su búfer. |
| `400` | JSON inválido o lote vacío o demasiado grande. | Revisa el firmware; no reintentes igual. |
| `401` | `device_id` desconocido, token incorrecto o nodo desactivado. | No reintentes en bucle; espera 30 min. |
| `422` | Todas las lecturas fueron rechazadas (ver `rechazadas`). | Descártalas; revisa la sonda o el reloj. |
| `5xx` / sin respuesta | Falla del servidor o de la red. | Conserva las lecturas y reintenta con espera creciente (1, 2, 4… hasta 5 min). |

Ejemplo de `201`:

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
- El router y los nodos están en la UPS. Si la UPS se agota, el silencio dispara "Sin datos" en el servidor, que es el comportamiento esperado.
- Nunca dejar el token en el código fuente versionado: guardarlo en NVS (`Preferences`) al instalar el nodo.
