# Figma Desktop MCP Gateway

Plugin de desarrollo para conectar un asistente MCP local con Figma Desktop. Puedes inspeccionar archivos, reutilizar instancias publicadas, crear pantallas editables con Auto Layout y exportar una vista previa. Los cambios se ejecutan en el archivo de Figma donde abriste el panel del plugin.

## Empieza aquí

| Si quieres…                                                          | Abre…                                                                                                                                                          |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clonar, instalar y conectar el plugin por primera vez                | [Instalación local](docs/installation/local.md)                                                                                                                |
| Dar acceso al plugin desde Codex, Claude, Cursor, VS Code u OpenCode | [Configuración de clientes MCP](docs/installation/clients.md)                                                                                                  |
| Probar la conexión y crear un primer marco                           | [Primera prueba y uso habitual](docs/user-guide/workflows.md#primera-prueba-en-un-borrador)                                                                    |
| Crear una pantalla con un kit publicado, como Babilio UI Kit         | [Ejemplo completo con una librería](docs/user-guide/usar-una-libreria.md)                                                                                      |
| Consultar herramientas, verificar el build o contribuir              | [Referencia MCP](docs/tool-reference/README.md) · [Pruebas de Figma Desktop](docs/developer-guide/desktop-verification.md) · [Contribuciones](CONTRIBUTING.md) |

## Instalación rápida

Necesitas Git, Node.js 22.13 o posterior, Figma Desktop y un archivo de Figma Design con permiso de edición. Desde una copia clonada del repositorio:

```sh
npm ci
npm run build
npm run setup
npm run start
```

1. Abre un borrador en Figma Desktop. En **Plugins → Development → Import plugin from manifest**, selecciona `dist/figma-plugin/manifest.json`.
2. Ejecuta **Figma Desktop MCP Gateway** desde **Plugins → Development**. Para la primera prueba activa **Settings → Test only** con el panel desconectado. En **Overview**, pega el código que imprimió `npm run setup` y pulsa **Connect**.
3. Ejecuta `node dist/cli.js configure` y usa las rutas que imprime para configurar un cliente MCP. El panel de Figma debe mostrar **Connected**.
4. Pide al asistente que ejecute `figma_workspace_list` e identifique el borrador. Cambia **Document access** a **Read and create** para que pueda crear una página `Primer flujo - prueba IA`. Sigue la [primera prueba](docs/user-guide/workflows.md#primera-prueba-en-un-borrador). [Guía oficial de desarrollo de plugins de Figma](https://developers.figma.com/docs/plugins/plugin-quickstart-guide/)

El código de emparejamiento se usa en el panel de Figma. El cliente MCP arranca `dist/mcp.js` localmente por stdio. Cada operación sobre el lienzo identifica el documento por su `documentRef`, y la página o capa por su ID. Mantén abierto el panel mientras el asistente trabaja.

## Cómo se conectan las piezas

```mermaid
flowchart LR
    A["Cliente de IA"] -->|"MCP stdio"| M["Adaptador MCP local"]
    M --> G["Gateway compartido en localhost"]
    G <-->|"SQLite local"| C["Catálogos e historial"]
    G <-->|"Conexión autenticada"| U["Panel del plugin"]
    U <--> S["Plugin API de Figma"]
    S <--> F["Archivo de Figma Design abierto"]
```

El gateway escucha en loopback. El panel controla los permisos y las aprobaciones, y puede pausar las operaciones de IA. El catálogo conserva metadatos consultables después de cerrar un archivo. Una instancia publicada sigue enlazada a su componente principal cuando Figma concede acceso a su clave. [Arquitectura](docs/architecture/overview.md) · [Seguridad](SECURITY.md)

## Verificación y desarrollo

Ejecuta `npm run format:check`, `npm run lint`, `npm run typecheck` y `npm test` para verificar los cambios. `npm run package` genera los paquetes locales. El [informe de implementación](docs/implementation-report.md) enumera lo verificado y el trabajo pendiente.
