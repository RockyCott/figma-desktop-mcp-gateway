# Figma Desktop MCP Gateway

Conecta Figma Desktop con una IA que pueda usar herramientas locales. Guarda las páginas de tus prototipos y librerías para que el asistente pueda encontrarlas por nombre. Si quieres que la IA cree o edite algo, abre el plugin en el archivo de destino y elige qué puede hacer.

## Empieza aquí

| Quiero…                                                  | Abre…                                                                                       |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Instalar el plugin y comprobar la conexión con mi IA     | [Guía ilustrada desde cero](docs/installation/local.md)                                     |
| Crear una página de prueba y ver un resultado en Figma   | [Primera prueba en un borrador](docs/user-guide/workflows.md#primera-prueba-en-un-borrador) |
| Usar mi prototipo y los componentes de un kit compartido | [Ejemplo completo con una librería](docs/user-guide/usar-una-libreria.md)                   |
| Configurar Claude, Cursor, VS Code, OpenCode o Codex CLI | [Otros asistentes compatibles](docs/installation/clients.md)                                |

Al abrir el plugin, sigue este orden: **Conectar este archivo** → **Guardar para la IA** → **Copiar mensaje de prueba**. En **Archivos guardados** puedes ver lo que quedó disponible para consultar.

![Panel de Figma Gateway en un prototipo de ejemplo, con la conexión activa y el botón para guardar](docs/images/guardar-para-la-ia.png)

El plugin se importa en Figma Desktop como herramienta local de desarrollo. Cada persona usa su propia instalación y los permisos de Figma que ya tiene.

## Desarrollo

Consulta la [arquitectura](docs/architecture/overview.md), la [referencia de herramientas](docs/tool-reference/README.md), las [pruebas en Figma Desktop](docs/developer-guide/desktop-verification.md) y la [seguridad de la conexión local](SECURITY.md).

Ejecuta `npm run format:check`, `npm run lint`, `npm run typecheck` y `npm test` para verificar los cambios. `npm run package` genera los paquetes locales.
