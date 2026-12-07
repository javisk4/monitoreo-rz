# Registro de decisiones

Este registro guarda el **fundamento** de los cambios: por qué se hizo cada cosa y de dónde viene la justificación.
Así, cuando se pide un cambio en Claude Code, se puede rastrear su origen.

## Cómo se usa
1. **Analizar** en el Proyecto de claude.ai: normativas, alternativas y textos para el informe.
2. **Cerrar con una ficha.** Al llegar a una decisión, se le pide a Claude: *"dame la ficha de decisión"*. Claude la entrega con el formato de abajo.
3. **Guardar.** La ficha se guarda como `D-XXX-tema.md` en esta carpeta.
4. **Pedir el cambio** en Claude Code: *"aplica la decisión D-XXX"*.
   - Claude lee la ficha y hace el cambio.
   - En el commit se anota `Decisión: D-XXX`.

## Formato de ficha
```markdown
# D-XXX · Título corto
- Fecha: AAAA-MM-DD
- Estado: propuesta | aprobada | aplicada | reemplazada por D-YYY
- Fuente: (normativa con artículo o sección, documento del curso, conversación de claude.ai, indicación del profesor)

## Contexto
Qué problema o pregunta había.

## Decisión
Qué se decidió, en concreto (valores, reglas, textos).

## Fundamento
Por qué. Cita textual o referencia a la fuente.

## Impacto en el sistema
Qué archivos o partes cambian (portal, SQL, simulador, informe, presentación).
```

## Índice
| N.º | Decisión | Estado | Fuente |
|---|---|---|---|
| D-001 | Supabase + GitHub Pages, un solo cliente | aplicada | Requisito del curso: gratis y simple |
| D-002 | Lectura cada 5 minutos | aplicada | Criterio del equipo |
| D-003 | Simulador solo local, no publicado | aplicada | Criterio del equipo |
| D-004 | Datos de lecturas por 30 días, luego resumen diario | aplicada | Objetivo (d) del proyecto |
| D-005 | Registro de clientes, activación por enlace y recuperación de contraseña | aplicada | Indicación de RZ, 2026-12-07 |
| D-006 | Sitio público en páginas separadas y con texto sutil | reemplazada por D-008 | Indicación de RZ, 2026-12-07 |
| D-007 | Cuenta de administrador RZ (monitoreo@) que ve y configura a todos los clientes | aplicada (contraseña de técnico: ver D-009) | Indicación de RZ, 2026-12-07 |
| D-008 | Rediseño comercial del sitio: 6 páginas, trato de "tú", Monitoreo "Próximamente" | aplicada | Documento de mejoras de RZ, 2026-12-07 |
| D-009 | Configuración solo para el administrador RZ, sin contraseña de configuración | aplicada | Indicación de RZ, 2026-12-07 |
