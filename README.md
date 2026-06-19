# Karaoke Server — Alex Rumbero

Servidor de renderizado rápido de videos karaoke. Convierte audio + letra sincronizada (LRC) en un MP4 con efecto karaoke usando FFmpeg. Una canción de 4 minutos se exporta en ~30-60 segundos.

## Despliegue en Render.com (gratis)

1. Crea una cuenta en https://render.com (gratis con GitHub)
2. Sube esta carpeta `karaoke-server` a un repo nuevo en GitHub (ej. `karaoke-server`)
3. En Render: **New → Web Service → Connect a repository** → selecciona el repo
4. Render detecta el `render.yaml` automáticamente y despliega el servidor
5. Espera ~2 minutos a que termine el deploy
6. Copia la URL del servicio (ej. `https://karaoke-server-alexrumbero.onrender.com`)
7. Copia el valor de la variable `KARAOKE_SECRET` desde Environment → tu servicio

## Conectar con la app de karaoke

En la app de Karaoke (karaoke-maker), abre la sección **Exportar**:
- Campo "URL del servidor": pega tu URL de Render
- Campo "Token": pega el valor de `KARAOKE_SECRET`
- Botón **Exportar con servidor** → envía el audio y la letra al servidor y descarga el MP4

## Limitaciones del plan gratuito de Render

- El servidor "duerme" después de 15 minutos sin uso
- La primera petición tras dormir tarda ~30 segundos en despertar
- 750 horas/mes gratis (suficiente para uso personal sin restricción práctica)

## Notas técnicas

- FFmpeg está preinstalado en el entorno de Render
- Fuente usada: Arial (disponible en todos los sistemas Linux)
- Si quieres Montserrat u otras fuentes, se pueden instalar en un `build.sh`
- El fondo del video es el color configurado en la app (degradados se convierten a color sólido en el servidor; imagen de fondo = próxima versión)
