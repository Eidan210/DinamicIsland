# Avisos de terceros

## Cou Cou (estilo visual de la isla)

`renderer/island-coucou.css` reutiliza valores de estilo (colores, radios,
tamaños y tipografía) de la hoja de estilos de Cou Cou para Windows
(`windows/src/style.css`, https://github.com/Louis-CFM/coucou), publicada con
licencia MIT. Solo se toma el estilo: el nombre, el personaje, los iconos, los
sonidos y las imágenes de Cou Cou no están cubiertos por la licencia MIT y no
se usan en Notch.

```
MIT License

Copyright (c) 2026 Louis Raillé

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## sherpa-onnx (palabra de activación de Hey Michi)

`helpers/WinHelper` usa el paquete `org.k2fsa.sherpa.onnx`
(https://github.com/k2-fsa/sherpa-onnx), publicado con licencia Apache 2.0,
para detectar «Hey Michi» en el equipo. El modelo de palabras clave que Michi
descarga a la carpeta de modelos viene del mismo proyecto. Revisa la licencia
del modelo en su página de descarga antes de distribuirlo dentro del
instalador.

## llama.cpp y modelos Qwen (IA en el equipo)

El instalador incluye `llama-server` de llama.cpp
(https://github.com/ggml-org/llama.cpp), publicado con licencia MIT, en su
versión con Vulkan para usar la tarjeta gráfica. Michi no incluye modelos en el
instalador: los descarga cuando la persona lo pide desde Hugging Face.
Qwen3-4B-Instruct-2507 y Qwen3-VL-4B-Instruct (con su proyector de visión) son
de Qwen (Alibaba Cloud) y se publican con licencia Apache 2.0, que permite
usarlos en una app que se vende.
