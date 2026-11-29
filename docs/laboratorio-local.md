# Laboratorio local: sensor → servidor → portal (en su PC)

Sirve para probar el recorrido completo de los datos **sin internet, sin hardware y sin cuentas**. Para la presentación final se usa la versión en la nube ([nube-paso-a-paso.md](nube-paso-a-paso.md)). Este modo es útil para probar cambios en la PC.

```
Sensor DS18B20 → ESP32 → Wi-Fi / módem → servidor → portal web
   (simulador-esp32.js hace de sensor + ESP32)   (servidor-local.js)   (modo "local")
```

El servidor local usa **el mismo contrato** que Supabase (ver `esp32-api.md`): la misma dirección `/rest/v1/rpc/ingesta`, el encabezado `X-Device-Token` y el mismo JSON.

> **Simulador visual:** con el servidor corriendo, abra `http://localhost:8080/simulador/`. Es el mismo simulador de la presentación (botones de puerta, falla, sensor, internet y luz) y por defecto envía a este servidor local.

## 1. Arrancar (dos terminales en VS Code)

**Terminal 1: el servidor**
```powershell
npm.cmd run servidor
```

**Terminal 2: el simulador de los 2 congeladores**
```powershell
npm.cmd run simulador:rapido
```
Primero envía 24 h de historial en lote (una lectura cada 5 min). Luego, en el **modo rápido**, envía una lectura cada 10 s para que se vean cambios mientras prueba. `npm.cmd run simulador` envía cada 5 min, igual que el sensor real.

**Navegador:** `http://localhost:8080/login.html` → **Entrar al laboratorio**. También funciona `cliente@puriscalena.cr` con la clave `rz-local`.

> No use Live Server para este modo: Live Server abre el portal en **modo demo** (datos inventados en el navegador).

## 2. Simular eventos (teclas en la terminal del simulador)

| Tecla | Qué simula | Qué debe pasar en el portal |
|---|---|---|
| `1` `2` | Elige el congelador | — |
| `f` | **Falla de frío**: la temperatura sube ~0,35 °C/min | Tras 15 min sobre −12 °C: **alarma de temperatura alta** |
| `p` | **Puerta abierta**: pico de 10 min | Sube y baja sola; **no** alarma |
| `s` | **Sonda desconectada** (−127 °C) | El nodo no envía nada. A los 15 min: **alarma "Sin datos"** |
| `c` | **Corte de internet** (otra vez `c` para volver) | El nodo guarda en búfer y al volver envía todo en lote |
| `n` | Vuelve a la normalidad | La alarma pasa a "resuelta" |
| `q` | Salir | — |

Las reglas se miden en **minutos reales**, aunque el modo rápido envíe cada 10 s. En ese modo la bitácora cuenta de más los «minutos fuera de rango», porque supone una lectura cada 5 min.

Otras opciones:
```powershell
npm.cmd run simulador -- --historial 0        # sin historial inicial
npm.cmd run simulador -- --nodo rz-0002       # solo el Congelador 2
```

## 3. Enviar una lectura a mano (como lo haría el ESP32)

```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:8080/rest/v1/rpc/ingesta" `
  -Headers @{ "X-Device-Token" = "token-local-0002" } -ContentType "application/json" `
  -Body '{"device_id":"rz-0002","temperatura_c":-18.4}'
```

## 4. Archivos

| Archivo | Para qué sirve |
|---|---|
| `servidor/servidor-local.js` | Recibe lecturas, evalúa alarmas cada minuto, sirve el portal y avisa en tiempo real |
| `servidor/ingesta.js` | Validación de lecturas (con pruebas en `tests/ingesta.test.js`) |
| `servidor/equipos-local.json` | Cliente, congeladores, usuario y tokens **de prueba** (solo para la PC) |
| `servidor/datos/lecturas.json` | Lecturas guardadas. No se sube a Git; bórrelo para empezar de cero |
| `herramientas/simulador-esp32.js` | Simulador de los nodos, con la misma lógica del firmware |

**Limitación:** el modo laboratorio no protege los datos. Es solo para pruebas en la PC.
