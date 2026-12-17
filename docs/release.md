# Release y versión

Este documento describe cómo se prepara y publica una versión. La configuración del repositorio y la
publicación de GitHub están en [repository.md](repository.md).

## Decisión de versión

Comprueba primero si el historial de Git sigue conteniendo commits del repositorio antiguo o privado.

- **Historial aún no limpio:** no se incrementa la versión; el cambio se integra en la versión en curso.
- **Historial limpio:** aplica la siguiente tabla.

| Impacto | Incremento |
|---|---|
| Incompatibilidad clara con configuración, API, comportamiento o formato de datos | `major` |
| Funcionalidad nueva retrocompatible | `minor` |
| Solo fixes y cambios pequeños retrocompatibles | `patch` |

Si hay duda entre `patch` y `minor`, se trata como `minor` y se explica en el resultado.

## Preparar la versión

1. Actualiza de forma coherente `package.json`, el lockfile, `plugins/telegram-bridge-guardian/VERSION` y
   `CHANGELOG.md`.
2. Ejecuta:

   ```bash
   npm ci
   npm run check
   npm run check:tests
   npm test
   npm audit --omit=dev --audit-level=high
   npm audit --audit-level=critical
   ```

3. Ejecuta `npm run package` si se va a distribuir el artefacto. El paquete incluye licencia, avisos, `VERSION`
   y el `tar.gz` con `SHA256SUMS`.
4. Comprueba que el paquete no incluye informes, logs, secretos, rutas personales ni artefactos locales.

## Publicar la release

1. Fusiona el cambio en `master` con el CI en verde.
2. Crea un tag anotado `vX.Y.Z` desde `master`.
3. El workflow de release valida que el tag coincide con `package.json`, `VERSION` y `CHANGELOG.md`, ejecuta
   typecheck, tests, auditorías y empaquetado, y publica el `.tar.gz` y el checksum en `dist/`.
4. Verifica la release publicada y el CI del tag.

Si el workflow falla, se puede publicar manualmente con `npm ci`, las comprobaciones de la sección anterior,
`npm run package` y el artefacto generado:

```bash
gh release create vX.Y.Z dist/telegram-bridge-guardian-X.Y.Z.tar.gz \
  --title "vX.Y.Z" --generate-notes
```

El paquete incluye `VERSION`, `LICENSE`, `NOTICE`, `THIRD-PARTY-NOTICES.md`, el `tar.gz` y el archivo de
checksums. No se publica una release sin petición explícita.
