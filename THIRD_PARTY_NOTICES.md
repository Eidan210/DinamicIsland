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

## sherpa-onnx (palabra de activación de Hey Michi y dictado)

`helpers/WinHelper` usa el paquete `org.k2fsa.sherpa.onnx`
(https://github.com/k2-fsa/sherpa-onnx), publicado con licencia Apache 2.0,
para detectar «Hey Michi» en el equipo y para ejecutar el dictado preciso. El
modelo de palabras clave que Michi descarga a la carpeta de modelos
(`sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20`) viene del mismo proyecto.
Revisa la licencia del modelo en su página de descarga antes de distribuirlo
dentro del instalador.

## Parakeet TDT 0.6B v3 (dictado preciso)

El dictado preciso usa el modelo `parakeet-tdt-0.6b-v3` de NVIDIA
(https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), publicado con licencia
Creative Commons Atribución 4.0 (CC-BY-4.0,
https://creativecommons.org/licenses/by/4.0/). Michi no lo incluye en el
instalador: lo descarga cuando la persona lo pide, en la versión convertida a
ONNX y reducida a int8 por el proyecto sherpa-onnx, sin más cambios.

## PaddleOCR v6, RapidOCR y ONNX Runtime (lector preciso de «Copiar texto»)

«Copiar texto» lee la pantalla en el equipo con los modelos PP-OCRv6 small de
detección y reconocimiento de PaddleOCR (https://github.com/PaddlePaddle/PaddleOCR),
de PaddlePaddle, publicados con licencia Apache 2.0
(https://www.apache.org/licenses/LICENSE-2.0). Michi los toma, sin cambios y en
formato ONNX, del paquete `rapidocr` 3.10.1 de RapidOCR
(https://github.com/RapidAI/RapidOCR, Apache 2.0), comprobando su SHA-256. El
instalador los lleva a `resources/ocr` junto con `LICENSE-RapidOCR.txt` y
`MODEL_LICENSES-RapidOCR.md`. La lista de letras del reconocimiento se lee del
propio modelo, que la trae dentro. El código que prepara la imagen y lee los
resultados es de Michi, escrito siguiendo los ajustes publicados por PaddleOCR y
RapidOCR.

Los modelos se ejecutan con ONNX Runtime 1.31.1 (`onnxruntime-node`,
https://github.com/microsoft/onnxruntime), de Microsoft, con licencia MIT. Su
licencia y sus avisos de terceros van en `resources/ocr/LICENSE-onnxruntime.txt`
y `resources/ocr/ThirdPartyNotices-onnxruntime.txt`.

## llama.cpp y modelos Qwen (IA en el equipo)

El instalador incluye `llama-server` de llama.cpp
(https://github.com/ggml-org/llama.cpp), publicado con licencia MIT, en su
versión con Vulkan para usar la tarjeta gráfica. Michi no incluye modelos en el
instalador: los descarga cuando la persona lo pide desde Hugging Face.
Qwen3.5-4B, Qwen3-4B-Instruct-2507 (el de versiones anteriores) y
Qwen3-VL-4B-Instruct (con su proyector de visión) son de Qwen (Alibaba Cloud) y
se publican con licencia Apache 2.0, que permite
usarlos en una app que se vende.

## Octicons (el logo de GitHub en los avisos de commits)

El logo de GitHub (`mark-github`) viene de Octicons
(https://github.com/primer/octicons), publicado con licencia MIT, y se usa sin
modificarlo para señalar los commits. GitHub y su logo son marcas de GitHub,
Inc.; Michi no está afiliado a GitHub.

```
MIT License

Copyright (c) 2026 GitHub Inc.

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

## Open-Meteo y GeoNames (el clima)

El clima lo da [Open-Meteo](https://open-meteo.com/) y su buscador de ciudades usa datos de
[GeoNames](https://www.geonames.org/), los dos con licencia CC BY 4.0. Michi solo los consulta si activas
el clima, y envía únicamente el nombre de la ciudad que escribes y sus coordenadas.

## Inter (letra de Michi y del instalador)

La isla usa la letra Inter (https://github.com/rsms/inter), de The Inter Project
Authors, publicada con licencia SIL Open Font License 1.1
(https://openfontlicense.org). El instalador lleva una copia modificada en
`installer/recursos/`: solo los pesos y las letras que usa, y con otro nombre
(«Michi Titulo», «Michi Cifra», «Michi Fuerte», «Michi Medio», «Michi Texto» y
«Michi Signo»). Esas copias siguen con la misma licencia.
