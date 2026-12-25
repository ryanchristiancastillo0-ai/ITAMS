Human.js 3.3.6 for ITAMS
Local browser library and five face models

1. Extract this archive on your computer. Copy the entire human folder into
   public/assets/vendor/ in your existing ITAMS project. Create vendor if
   needed. You should see public/assets/vendor/human/human.php and the
   models folder beside it. If a human folder already exists, back it up
   before replacing files. Do not nest two human directories.

2. For a local test, open the folder that contains public in VS Code.
   In its PowerShell terminal, run the following command if the server
   is not running yet.

   php -S 127.0.0.1:8000 -t public

   Open http://127.0.0.1:8000/assets/vendor/human/check.html in a browser.
   Use your existing server address if it differs. Click Check files.
   Expect "All 5 models loaded". The check runs without camera access.
   The test files check.html and check.js can be removed together afterward.

3. On InfinityFree, use the same web root that currently serves your
   assets folder. If it is htdocs, upload the extracted folder to
   htdocs/assets/vendor/human/ using binary transfer. Do not upload the
   ZIP. Keep both .part files next to human.php and both files for each
   model together. Use the same /assets/vendor/human/check.html URL on
   your domain to check your upload.

How the files work

The standard Human.js bundle is 1,583,774 bytes. InfinityFree's free plan
lists a 1 MB limit for each JS file. The included human.php reads two
fixed files, human.1.part and human.2.part, to serve the original browser
bundle byte for byte. Load human.php with a regular script tag. Do not
include it with PHP require or load either .part file as a script.
No Composer, npm, build step or CDN connection is needed by the site.

The check uses a CPU backend for a basic model load test. It verifies the
script integrity and loads the models for face detection, facial landmarks,
face description, anti-spoofing and liveness. Other Human features such as
hand tracking and emotion analysis are disabled to avoid extra downloads.

Example for a site served from the domain root

<script src="/assets/vendor/human/human.php?v=3.3.6"
        integrity="sha384-vASLsXJSh9FIgw41jM2fwBSF2MoEPlegwV4SO9G3NeyRMcWf7XjSdYvU6MlwOfQl"></script>

Use the following configuration in your own JavaScript after the script loads.
Adjust the base URL if your project runs under a subdirectory.

const human = new Human.Human({
  modelBasePath: '/assets/vendor/human/models/',
  face: {
    enabled: true,
    mesh: { enabled: true },
    description: { enabled: true },
    iris: { enabled: false },
    emotion: { enabled: false },
    antispoof: { enabled: true },
    liveness: { enabled: true }
  },
  body: { enabled: false },
  hand: { enabled: false },
  object: { enabled: false },
  gesture: { enabled: false },
  segmentation: { enabled: false }
});

Call await human.load() inside an async function when the user requests
the feature. Loading all models on every page will add unnecessary traffic.

Troubleshooting

If you get a 404, confirm the actual public path and check for a nested
human folder. If you see a PHP source file, stop and configure PHP before
continuing. If a model fails, use the Network tab to check that each file
returns its real content instead of a login page or cached fallback HTML.
If you use a PWA, make sure your service worker does not return cached HTML
for missing assets. Re-upload incomplete files using binary transfer.

Scope

The package has no login handler, no database access and no enrollment.
Do not create an authenticated PHP session from a browser-reported score,
embedding or liveness result. Keep your existing server authentication.
The check verifies loading only. It cannot measure face matching accuracy.

Provenance

Human.js by Vladimir Mandic. See human/LICENSE.txt for the library license.
Project     https://github.com/vladmandic/human
Bundle      https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/dist/human.js
Models      https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6/models/
Model info  https://github.com/vladmandic/human/wiki/Models
Host limits https://forum.infinityfree.com/t/file-size-and-upload-limits/49308
Original JS SHA-256
5f240e5d2d60459f07aaa7df2cb129fd3f954c78dd05581cf6f8a30646779013
