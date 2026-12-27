Programa de vídeo en directo y grabación, con NDI, cámaras PTZ, videollamadas y plugins de OBS.

## Descargar
- **Mac Intel** (macOS 13.5 o posterior): el archivo `.dmg`
- **Windows** (64 bits): el archivo `.exe`

## Instalar en Mac
1. Abre el `.dmg` y arrastra Cabina Studio a Aplicaciones.
2. El programa no lleva firma de Apple y macOS lo bloqueará la primera vez: ve a **Ajustes del Sistema → Privacidad y seguridad** y pulsa **Abrir igualmente**. También puedes ejecutar en Terminal `xattr -dr com.apple.quarantine "/Applications/Cabina Studio.app"`.
3. Permite cámara, micrófono y **red local** cuando lo pida.

## Instalar en Windows
El instalador no está firmado. Si aparece SmartScreen, pulsa **Más información → Ejecutar de todas formas**.

## Novedades
- **Cámara virtual:** botón nuevo abajo, junto a Grabar y Emitir. Tu programa aparece como una webcam en Zoom, Meet, TikTok Live Studio y otras, en **horizontal o vertical**. Se puede cambiar de forma con la cámara encendida.
- **Diseño nuevo:** consola más limpia, con marco ámbar para la previa y verde para lo que está en el aire, palanca de transición vertical, menú de sesión, ajustes por secciones e iconos nuevos. Se adapta a pantallas pequeñas.

## Encender la cámara virtual por primera vez
Pulsa **Cámara virtual** y sigue el botón de instalar. Se usa la cámara oficial de OBS Studio, porque los sistemas exigen una cámara firmada.
- **Mac:** Cabina copia OBS a Aplicaciones (déjalo ahí). Después actívala en **Ajustes del Sistema → General → Ítems de inicio y extensiones → Extensiones de cámara** (macOS 15) o en **Privacidad y seguridad** (macOS 13 y 14).
- **Windows:** acepta el permiso de administrador.

En la otra aplicación elige la cámara **OBS Virtual Camera**. Lleva imagen, no sonido. No la uses a la vez desde OBS. Si una aplicación recorta o estira la vertical, activa **Centrar la vertical en una imagen 16:9**.

## Por confirmar en Mac
En la máquina de pruebas (macOS 15, Intel) otro programa recibió bien la imagen horizontal y la vertical. El paso de aprobarla a mano en Ajustes del Sistema, y su uso con Zoom o TikTok, no se han podido probar ahí. Tampoco la mejora con la gráfica integrada. Haz una prueba antes de un directo.
