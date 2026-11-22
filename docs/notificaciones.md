# Notificaciones de alarmas

## Hoy (prototipo)

`js/portal/notify.js` define una interfaz de **notificadores**:

```js
{ nombre: "telegram", enviar(alarma, equipo, comercio) { /* ... */ } }
```

y trae dos implementados:

| Notificador | Qué hace |
|---|---|
| `consola` | `console.warn` con el texto de la alarma (útil para depurar). |
| `pantalla` | Aviso rojo dentro del portal y, si el usuario lo activó, dos pitidos (Web Audio). |

Reglas que ya se cumplen:
- Solo avisan las alarmas **activas**: `debeNotificar()` en `rules.js`.
- Una alarma **revisada** ("Marcar como revisada") no vuelve a avisar, pero queda en el historial.
- Cada alarma se avisa una sola vez por navegador (la lista se guarda en `localStorage`).

**Limitación:** estos avisos solo funcionan **con el portal abierto**. Un dueño dormido no ve una pestaña. Los avisos reales deben salir **del servidor**.

## La escalera de avisos (fase posterior)

El aviso sube de nivel si nadie revisa la alarma:

| Nivel | Canal | Cuándo | Por qué |
|---|---|---|---|
| 1 | **Push** (Web Push o app) | Al abrirse la alarma | Gratis e inmediato; puede pasar desapercibido. |
| 2 | **Pushover** | 10 min sin revisar | Ignora el modo silencio del teléfono (prioridad de emergencia). |
| 3 | **SMS** | 20 min sin revisar | Llega sin internet en el teléfono. |
| 4 | **Llamada** | 30 min sin revisar | Despierta a alguien de noche. Al encargado y luego al dueño. |

Los tiempos son un ejemplo: conviene configurarlos por comercio. Una carnicería con una cámara llena tolera menos espera que una vitrina de bebidas.

### Dónde se implementa

En la función `evaluar_alarmas()` de `supabase/schema.sql` (cada minuto con pg_cron), después de abrir y cerrar alarmas:

```ts
// Pseudocódigo de escalarAvisos(supabase, ahora)
const ESCALERA = [
  { nivel: 1, minutos: 0,  canal: push },
  { nivel: 2, minutos: 10, canal: pushover },
  { nivel: 3, minutos: 20, canal: sms },
  { nivel: 4, minutos: 30, canal: llamada },
];
for (const alarma of await alarmasActivas()) {           // estado = 'activa' (no revisadas)
  const minutos = (ahora - Date.parse(alarma.inicio)) / 60000;
  const siguiente = ESCALERA.find((p) => p.nivel === alarma.nivel_aviso + 1);
  if (siguiente && minutos >= siguiente.minutos) {
    await siguiente.canal.enviar(alarma, contactosDelComercio);
    await actualizar(alarma.id, { nivel_aviso: siguiente.nivel, ultimo_aviso_en: ahora });
  }
}
```

La tabla `alarmas` ya tiene las columnas `nivel_aviso` y `ultimo_aviso_en` para esto. Cuando alguien marca la alarma como revisada (`estado = 'reconocida'`), sale de `alarmasActivas()` y la escalera se detiene.

### Canales sugeridos para Costa Rica

| Canal | Servicio | Notas |
|---|---|---|
| Push | Web Push (Service Worker + VAPID) o Firebase Cloud Messaging | Requiere que el usuario acepte notificaciones en el celular. |
| Pushover | pushover.net | Pago único por plataforma; la prioridad 2 repite hasta que se confirme. |
| Telegram | Bot API | Gratis y sencillo; buena alternativa a Pushover. |
| WhatsApp | WhatsApp Business Cloud API (Meta) | Requiere plantillas aprobadas y número verificado; tiene costo por conversación. |
| SMS y llamada | Twilio u otro proveedor con números de CR | Costo por mensaje o minuto; la llamada puede usar texto a voz. |

### Buenas prácticas

- **Resolución:** avisar también cuando la alarma se resuelve ("Congelador 1 volvió a −18,2 °C"), para que nadie haga un viaje innecesario.
- **Horario silencioso:** no aplica a alarmas. Las alarmas de temperatura deben sonar a cualquier hora; esa es la razón del servicio.
- **Agrupar:** si un apagón dispara "sin datos" en todos los equipos del comercio a la vez, enviar **un** aviso ("Carnicería Puriscaleña: 2 equipos sin datos, posible corte de luz") en lugar de tres.
- **Registro:** guardar cada aviso enviado (canal, hora, resultado) en una tabla `avisos` para auditoría.
- **Vigilar al vigilante:** si la tarea de las 5 min deja de correr, nadie se entera. Conviene un *heartbeat* externo que avise a RZ.
