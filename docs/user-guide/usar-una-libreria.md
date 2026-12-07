# Usa tu prototipo y una librería compartida con la IA

Vas a crear una pantalla para pedir vacaciones con un selector de fecha y un campo de formulario. Este ejemplo usa **Portal de operaciones** como prototipo y **Babilio UI Kit** como librería. Puedes seguirlo con otro kit y cambiar los nombres de los componentes.

Antes de empezar, verifica que ya completaste la [primera prueba de conexión](workflows.md#primera-prueba-en-un-borrador).

## 1. Guarda el prototipo que la IA usará de referencia

1. Abre tu prototipo en **Figma Desktop**. Haz clic derecho en el lienzo y abre **Plugins → Development → Figma Desktop MCP Gateway**.
2. Conecta el archivo con **Probar solo en páginas nuevas** desmarcado y deja **Solo lectura**.
3. Abre la página que quieres usar como referencia, por ejemplo **Solicitudes**. En **Inicio**, despliega **Página actual · Elegir páginas** si quieres incluir más de una.
4. Pulsa **Guardar para la IA**. Verás **Guardado para la IA** con un recuento. Puedes cerrar el plugin en el prototipo si solo quieres consultar lo guardado.

## 2. Guarda los componentes del kit

### Si puedes abrir el archivo fuente de la librería

1. En el prototipo, abre **Assets → Libraries**, selecciona el kit y pulsa **Open file**. También puedes abrirlo directamente desde su enlace en Figma.
2. Ejecuta el plugin en el archivo fuente. Conéctalo con la opción de prueba desmarcada y el permiso **Solo lectura**.
3. En **Inicio**, elige las páginas de componentes. Para este ejemplo podrían llamarse **Formularios** y **Fechas**. Pulsa **Guardar para la IA**.
4. Abre **Archivos guardados**, selecciona la copia de la librería, elige **Componentes**, escribe `Date picker` o `Input group` y pulsa **Buscar**. Deberías ver los nombres que existan en tu kit. Figma verifica si un componente del archivo fuente se puede importar al insertarlo.
5. Deja el archivo fuente abierto si la IA necesita inspeccionarlo en vivo. Para buscar componentes en la copia, puedes cerrarlo.

### Si solo ves la librería en Assets

1. Abre un **borrador nuevo**. En el plugin, activa el modo de prueba, conecta el borrador y elige **Ajustes → Leer y crear**.
2. En el chat, pide: «Crea una página nueva en mi borrador llamada “Componentes del kit - prueba IA” y déjala abierta». El plugin debe crear la página para que el modo de prueba la pueda usar.
3. En Figma, abre **Assets** en la barra lateral izquierda. Pulsa el icono de **Libraries**, busca **Babilio UI Kit**, abre el kit y pulsa **Add to file** si aún no está añadido. Si el kit no aparece en un borrador, revisa el acceso a librerías en los ajustes de tu cuenta. [Añadir una librería en Figma](https://help.figma.com/hc/en-us/articles/1500008731201-Add-or-remove-a-library-from-a-design-file) · [Habilitar librerías en borradores](https://help.figma.com/hc/en-us/articles/360038743434-Enable-access-to-libraries-in-your-drafts)
4. En **Assets**, busca **Date picker** y arrástralo a la página de prueba. Repite con **Input group**. Si hay variantes, arrastra la que quieras usar. [Capturas oficiales de Assets e inserción de instancias](https://help.figma.com/hc/en-us/articles/360039150173-Create-and-insert-component-instances)
5. Vuelve a **Inicio** del plugin y pulsa **Guardar para la IA**. Después abre **Archivos guardados**, selecciona la copia **Componentes del kit - prueba IA** por su nombre de página y busca los dos componentes. Cuando Figma permite resolver la instancia, aparece como **Componente · Publicado**. Puedes guardar más instancias en otra tanda si necesitas ampliar la selección.

Las capturas usan un prototipo y una librería de ejemplo. Los botones son los mismos que verás con tu equipo.

![Archivos guardados con una búsqueda que encuentra Date picker como componente publicado de la librería](../images/buscar-en-libreria.png)

## 3. Pide una pantalla de prueba que use ambos archivos

Mantén conectado el **borrador de destino**. Añade allí la librería desde **Assets → Libraries** si aún falta. En **Ajustes**, elige **Leer y crear**. Si seguiste ambos recorridos en el mismo borrador, puedes dejar abierto el plugin y usar una segunda página de prueba.

Pega este mensaje en la IA y cambia los nombres entre comillas por los que usaste:

> Usa Figma Gateway. Consulta la copia de «Portal de operaciones» para entender el flujo de solicitudes. Busca «Date picker» e «Input group» en la última copia de «Babilio UI Kit» o en la página guardada «Componentes del kit - prueba IA». En el borrador de Figma que tengo conectado, crea una página nueva llamada «Solicitud de vacaciones - prueba IA». Crea allí un frame editable con Auto Layout, el título «Solicitar vacaciones» y una instancia publicada de cada componente que encontraste. Si falta alguno o Figma no permite importarlo, dime cuál falta antes de sustituirlo. Usa los archivos originales solo como referencia.

Al terminar, deberías ver en Figma:

1. La página **Solicitud de vacaciones - prueba IA** en tu borrador.
2. Un frame con el título y dos capas de tipo instancia.
3. Al seleccionar cada instancia, el icono de rombo de instancia y las propiedades del componente en el panel de diseño. Puedes pedir a la IA que confirme el componente principal y exporte una vista previa.

## 4. Mantén al día lo que la IA ve

- **Cambió tu prototipo.** Vuelve al archivo, elige las mismas páginas y pulsa **Actualizar copia para la IA**.
- **El equipo actualizó la librería.** Revisa las actualizaciones desde **Assets → Libraries** en Figma. Luego actualiza la copia del archivo fuente o la página de instancias que guardaste.
- **Guardado parcial.** Guarda un grupo más pequeño de páginas o una página con las instancias concretas que necesitas. Si falta un componente publicado, vuelve a arrastrarlo desde **Assets** y actualiza esa copia.
- **La IA encuentra el nombre pero no lo puede colocar.** Revisa el kit y los permisos en el borrador de destino. Usa la variante exacta y comprueba que la capa de referencia siga siendo una instancia conectada al componente principal.

Figma da acceso al plugin archivo por archivo. La vista **Archivos guardados** reúne tus copias locales. Para usar un componente de otra librería, Figma debe conceder acceso en el archivo de destino. Las variables de librerías habilitadas dependen del soporte de Figma y el acceso del usuario. [API de librerías de Figma](https://developers.figma.com/docs/plugins/api/figma-teamlibrary/)
