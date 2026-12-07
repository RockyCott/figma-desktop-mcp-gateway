# Tu primera prueba con Figma y la IA

## Primera prueba en un borrador

Completa la [instalación y conexión](../installation/local.md) en un borrador nuevo de **Figma Design**. El panel debe mostrar **Conectado** y debes haber marcado **Probar solo en páginas nuevas, sin tocar mi diseño** antes de conectar.

| Paso                             | Dónde haces clic o qué envías                                                                            | Qué debes ver                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 1. Comprueba la lectura          | En **Inicio**, pulsa **Copiar mensaje de prueba**. Pégalo y envíalo en el chat de tu IA.                 | La IA dice el nombre del borrador abierto.                                      |
| 2. Permite crear                 | En el plugin abre **Ajustes → Qué puede hacer la IA** y elige **Leer y crear**.                          | El pie del panel muestra **Leer y crear**.                                      |
| 3. Pide un cambio aislado        | Copia el mensaje de abajo y envíalo a la IA.                                                             | Aparece la página **Primer flujo - prueba IA** en la lista de páginas de Figma. |
| 4. Guarda la prueba              | Abre **Inicio** en el plugin. En la página **Primer flujo - prueba IA**, pulsa **Guardar para la IA**.   | Aparece **Guardado para la IA** y el número de elementos.                       |
| 5. Confirma qué quedó disponible | Abre **Archivos guardados**, elige la copia de tu borrador, selecciona **Pantallas** y pulsa **Buscar**. | Aparece **Prueba del gateway** en la lista.                                     |

> Usa Figma Gateway en mi borrador de Figma. Crea una página nueva llamada «Primer flujo - prueba IA». Dentro de esa página, crea un frame llamado «Prueba del gateway» de 420 × 160 con Auto Layout vertical y un texto editable que diga «Conexión verificada». Dime dónde verlo en Figma. Trabaja solo en la página que acabas de crear.

En Figma haz clic en la página **Primer flujo - prueba IA**. En la lista de capas, despliega **Prueba del gateway**. Puedes seleccionar su texto y cambiarlo como cualquier texto de Figma.

Si Figma rechaza la creación, comprueba que elegiste **Leer y crear** y que la IA incluyó el sufijo exacto ` - prueba IA`. El modo de prueba reconoce las páginas que el plugin crea durante esa sesión. Si cierras el panel y vuelves a abrirlo, crea una nueva página de prueba con otro nombre para seguir trabajando en ese modo.

## Guarda tus prototipos de trabajo

1. Abre el archivo original en Figma Desktop, ejecuta el plugin y conéctalo con la opción de prueba desmarcada. Deja **Solo lectura** para compartir información con la IA sin escribir en el lienzo.
2. Abre la página de tu flujo. Pulsa **Guardar para la IA**. Para incluir varias, despliega **Página actual · Elegir páginas**, marca las que quieras y guarda. Puedes guardar hasta 12 páginas en una tanda.
3. En **Archivos guardados** elige la copia. Para ver pantallas, selecciona **Pantallas** y pulsa **Buscar**. Si guardaste dos grupos del mismo archivo, verás una copia por cada grupo.
4. Abre el siguiente prototipo y repite. El mismo asistente podrá consultar todos los que hayas guardado en este equipo.

![Panel conectado mostrando la página del prototipo y la opción Guardar para la IA](../images/guardar-para-la-ia.png)

> Usa Figma Gateway. Revisa la copia guardada de «Portal de operaciones». Dame una lista de las pantallas del flujo «Solicitudes» y dime qué información estás tomando de la copia. Si necesitas inspeccionar una capa o interacción en vivo, dime qué archivo debo abrir.

Una copia incluye nombres de páginas y pantallas, puntos de inicio del prototipo, componentes y metadatos de diseño que el plugin logró leer. Para inspeccionar capas concretas o hacer cambios, abre el archivo con el plugin conectado. Las copias se guardan en tu equipo, se actualizan cuando tú pulsas el botón y pueden compartir información con el asistente que las consulta. Para usar una librería junto al prototipo, sigue el [ejemplo con un kit compartido](usar-una-libreria.md).

## Elige qué puede hacer la IA

| En Ajustes elige…                    | Úsalo para…                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| **Solo lectura**                     | Consultar, guardar páginas, inspeccionar o exportar. Es el permiso inicial.                       |
| **Leer y crear**                     | Añadir páginas, pantallas, textos e instancias. Úsalo para la primera prueba.                     |
| **Leer y editar**                    | Ajustar capas existentes. Indica el archivo y la página concretos en el chat.                     |
| **Acceso completo con aprobaciones** | Solicitar eliminaciones. Revisa la solicitud y aprueba solo la capa prevista en **Aprobaciones**. |

Pulsa **Pausar IA** en **Ajustes** si quieres detener nuevas operaciones mientras revisas el lienzo. Usa **Reanudar IA** para continuar.

## Exportar y revisar

Selecciona el frame que quieras ver y pide en el chat: «Exporta como PNG el frame que tengo seleccionado y dime su nombre». Si tu asistente puede mostrar imágenes, verás la vista previa en el chat. También puedes pedir al asistente el identificador del archivo y del frame para guardar la imagen desde la terminal:

```sh
node dist/cli.js export "REFERENCIA_DEL_ARCHIVO" "ID_DEL_FRAME" PNG
```

La salida muestra la ruta del PNG en `path`. Si la imagen es demasiado grande, pide que se exporte a menor escala.

## Volver a vincular el mismo archivo

En algunas instalaciones Figma no proporciona al plugin un identificador reutilizable. Antes de cerrar ese archivo, abre **Ajustes → Opciones avanzadas → Copiar referencia del archivo** y guarda ese texto junto al nombre del archivo.

1. Vuelve a abrir el **mismo archivo** de Figma y ejecuta el plugin.
2. En **Inicio**, antes de conectar, despliega **Volver a vincular un archivo guardado**. Pega la referencia en **Referencia guardada del archivo**.
3. Pulsa **Conectar este archivo**. Elige las mismas páginas de la copia anterior y pulsa **Actualizar copia para la IA**.

Si guardaste por error dos copias separadas, abre **Archivos guardados**, selecciona la que sobra y confirma **Eliminar**. Esta acción borra la copia local y sus versiones.

Si la IA pierde la conexión mientras trabaja, revisa **Ajustes → Ver actividad** y el lienzo antes de repetir el pedido. El cambio puede haberse aplicado justo antes de perder la conexión.
