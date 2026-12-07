# Otros asistentes de IA compatibles

Para Codex en la app de escritorio, sigue la [instalación ilustrada](local.md#4-añade-la-conexión-en-tu-asistente). Si ya usas otro asistente, configúralo una sola vez para todos tus archivos. El plugin abierto en Figma atiende al archivo de diseño. El cliente de IA descubre y ejecuta herramientas lanzando el adaptador local por **stdio**.

## Obtén las rutas

Desde la raíz de la copia compilada o del runtime extraído, ejecuta:

```sh
node dist/cli.js configure
```

El resultado contiene `command`, con la ruta absoluta del ejecutable de Node, y `args`, con la ruta absoluta de `dist/mcp.js`. Usa esos valores en la configuración del cliente. Mantén el ejecutable y el script como argumentos separados aunque sus rutas tengan espacios. Si cambiaste `FIGMA_GATEWAY_HOME` o `FIGMA_GATEWAY_PORT`, añade esas variables a la configuración del servidor MCP con los mismos valores de la instalación local. El código de conexión se pega únicamente en Figma.

## Ejemplo con Codex CLI

Sustituye las dos rutas por los valores impresos por `configure`:

```sh
codex mcp add figma-gateway -- "/ruta/absoluta/a/node" "/ruta/absoluta/al/proyecto/dist/mcp.js"
codex mcp list
```

Inicia una nueva sesión de Codex y pide: «Usa `figma_diagnostics_status` y `figma_workspace_list`. Dime qué documento de Figma está conectado y cuál es su referencia». `diagnostics_status` comprueba que el cliente llega al gateway y `workspace_list` comprueba que el gateway conoce el panel de Figma. [Configuración MCP de Codex](https://developers.openai.com/codex/mcp/)

## Otros clientes

| Cliente        | Configuración de un servidor local                                                                                                                                                                                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code    | Ejecuta `claude mcp add --transport stdio --scope user figma-gateway -- "/ruta/a/node" "/ruta/al/proyecto/dist/mcp.js"`. [Documentación](https://code.claude.com/docs/en/mcp)                                          |
| Claude Desktop | Añade la entrada a `mcpServers` en `claude_desktop_config.json` desde los ajustes de desarrollo y reinicia la aplicación. [Servidores MCP locales](https://modelcontextprotocol.io/docs/develop/connect-local-servers) |
| Cursor         | Añade la entrada a `mcpServers` en `.cursor/mcp.json` o en la configuración de usuario. [Documentación](https://cursor.com/docs/context/mcp)                                                                           |
| VS Code        | Añade la entrada a `servers` en `.vscode/mcp.json` con `type: "stdio"`. Abre el chat en modo agente. [Documentación](https://code.visualstudio.com/docs/agents/reference/mcp-configuration)                            |
| OpenCode       | En `opencode.json`, usa una entrada `mcp.figma-gateway` con `type: "local"` y `command` como matriz de rutas al ejecutable y al script. [Documentación](https://opencode.ai/docs/mcp-servers/)                         |

Consulta los [archivos JSON de ejemplo](../../examples/client-configurations). En Windows, los ejemplos JSON aceptan rutas como `C:/Program Files/nodejs/node.exe`, mientras que en los comandos de terminal debes mantener las comillas si hay espacios.

Las aplicaciones cloud de ChatGPT requieren un servidor remoto o un túnel compatible. Este proyecto se distribuye para clientes locales que pueden ejecutar stdio. [Conexiones MCP en ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

## Comprueba que el asistente puede operar

Pide primero una lectura. Una herramienta listada por tu cliente puede devolver el estado del gateway incluso con Figma desconectado. Confirma que el archivo aparece como conectado antes de pedir cambios. El soporte para recursos, prompts y visualización de imágenes depende del cliente. Si el PNG llega pero tu cliente no puede abrirlo, usa el [comando de exportación local](../user-guide/workflows.md#exportar-y-revisar).
