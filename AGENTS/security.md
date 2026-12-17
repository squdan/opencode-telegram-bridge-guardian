# Seguridad

## Seguridad no negociable

1. **Fail-closed.** Una región no interpretada, un comando desconocido o una ruta dudosa se convierten en
   `unknown`/revisión, nunca en `allow`.
2. **El LLM no autoriza.** La política determinista, el análisis local, el hash del comando y la confianza
   mínima mandan. El LLM solo puede vetar o añadir capacidades.
3. **Nunca autoaprobar** `unknown`, `outside.workspace`, `secrets.read`, `proc.privileged`, `disk.destroy`,
   `system.power` ni `pkg.publish`, salvo la excepción acotada de `unknown` en el perfil amplio descrita en la
   sección siguiente.
4. **No ampliar la autoaprobación para evitar solicitudes de permiso.** No cambiar categorías, presets,
   `allowMediumRisk`, `allowHighRisk`, `allowInlineExecution` ni `minLlmConfidence` sin una petición explícita.
5. **No exponer secretos.** Nunca imprimir tokens, chat IDs, claves, `.env`, `telegram.env`,
   `service.json`, variables de entorno sensibles ni el input crudo de una herramienta.
6. **No eludir la política.** No ocultar comandos en scripts temporales, variables o wrappers para que no se
   analicen.
7. **No debilitar tests** para que pasen. Si un comportamiento cambia, se actualiza la documentación y el test
   con justificación.
8. Mantener el escape HTML, el límite de 64 bytes de `callback_data`, la redacción y el aislamiento por
   workspace.
9. Los mensajes visibles se escriben en `shared/i18n/es.ts` y `shared/i18n/en.ts`; no se hardcodean.
10. Los archivos nuevos conservan la cabecera SPDX `GPL-3.0-or-later` cuando corresponda.
11. **Nunca reproducir ni ejecutar secretos.** Queda prohibido copiar, pegar, imprimir, registrar o pasar a un
   comando, script, test, prompt o respuesta cualquier token, clave, contraseña, cookie, cabecera de
   autorización o credencial, aunque ya aparezca en un log, un informe, un ejemplo o un mensaje. No se usa un
   secreto ni siquiera para comprobar una redacción, un patrón o una conexión: se emplean valores sintéticos
   con el mismo formato, nunca valores reales. Si aparece un secreto sin redactar, no se copia, se conserva el
   fichero, se avisa y se recomienda rotarlo.

### Excepción acotada de `unknown` en el perfil amplio

La única excepción al veto de `unknown` exige **todas** estas condiciones:

- perfil `wide` con `allowMediumRisk`, `allowHighRisk` y las categorías de la política activas;
- recomendación local `once`, riesgo no crítico y sin `deny` determinista;
- LLM `approve` con confianza **≥ 0,85**, hash del comando coincidente y sin truncación;
- `hasCommand` y `analysisSafe` verdaderos;
- ninguna otra capacidad de `NEVER_AUTO_APPROVE` en el análisis local ni en el del LLM;
- `proc.exec` sin `runtime` o `proc.inline` sigue siendo manual;
- las capacidades que añada el LLM se evalúan en modo estricto: no se ignora `outside.workspace` ni ningún
  riesgo concreto solo porque el AST local no lo haya visto; solo se admiten adiciones estructurales o de
  lectura (`fs.read`, `fs.meta`, `git.read`, `tests`, `runtime`, `env.path`);
- el resultado queda marcado en el informe (`wideUnknownAutoApproval`) y en el motivo de la decisión.

El perfil básico y el medio no se benefician de esta excepción. Cualquier otra capacidad vetada sigue siéndolo.

