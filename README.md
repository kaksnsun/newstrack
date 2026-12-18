# Newstrack

Newstrack is a single-user web app for tracking news across sources. Collect articles by topic, search your archive, and generate briefings with citations that take you back to the original passages.

## Run locally

Use Node.js 24 and npm. From the repository root, run the following commands.

```sh
npm ci
npm start
```

Open [Newstrack](http://127.0.0.1:3220/). The server listens on the loopback interface only. Set `PORT` to change the default port. The interface supports English and Chinese.

## Connect models

Start your model services separately. In **Settings → Model management**, edit each connection, enter the API base URL and any required key, choose a detected model, then select **Verify and save**. Newstrack uses `GET /models` relative to each base URL to discover available models.

| Connection | Role | Required inference endpoint |
| --- | --- | --- |
| LLM | Article summaries, full-text review, briefings and chat | OpenAI-compatible `POST /chat/completions` |
| JEV | Screening candidate stories for relevance | System One `POST /systemone` |

A server can handle both roles if it implements both protocols. JEV must return a numeric `answers.relevant.noul` score between 0 and 1.

## Follow a topic

1. In **Projects**, create a project, select publishers or add public websites and RSS/Atom feeds, and describe what you want to follow. Choose a single run or a collection schedule.
2. In **Inbox**, search headlines and article text, filter by project or date, and save stories. In **News Map**, explore locations and open the latest matching briefing.
3. In **Briefing**, choose projects, a time range and a template. Enable **Ongoing tracking** for a full briefing followed by daily updates covering newly collected material. The schedule uses the device time zone detected when you save it.
4. Use **Chat** to ask questions about a project or selected stories. Follow citations to the archived passages and check important claims against the sources.

Collection and briefing schedules run independently. You can close the browser. Keep the computer awake, the Node.js server running, and the required sources and models reachable.

## Data and backups

The library defaults to `data/` beside `server.mjs`. Set `NEWS_DESK_DATA` before first launch to use a different startup directory. Projects, articles, briefings, chat history and unsent chat drafts share one library.

- **Settings → Data storage → Change folder** copies your library, backups and model settings, including keys, to a new folder. The original remains in place.
- **Backup history → Back up now** creates a manual snapshot in the active library. Snapshots include chats and drafts and exclude model connection files and earlier backups. Keep important copies on a separate disk.

Use a private folder. Newstrack stores data and keys without application-level encryption. Remote models receive the questions and source material needed for their tasks. See [Local storage](STORAGE.md) for migration and backup details.

## Development

Run `npm test` for the automated suite. To exercise scheduled collection and briefing generation after moving a temporary library, run `node test/headless-schedules.mjs --relocate`. The scheduler test uses simulated feeds and models and takes about a minute.

Rebuild the browser bundles after editing their source files in `src/`.

```sh
npm run build:map
npm run build:globe
```

## Map data and credits

The offline place index combines [GeoNames](https://www.geonames.org/) data licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) with [Natural Earth](https://www.naturalearthdata.com/) public-domain data. Newstrack selects and joins place records, adjusts labels, rounds coordinates and sorts entries. The map outlines come from [World Atlas](https://github.com/topojson/world-atlas). Map markers are approximate.

<details>
<summary>License notices for bundled map data and code</summary>

```text
world-atlas
Copyright 2013-2019 Michael Bostock

topojson-client
Copyright 2012-2019 Michael Bostock

d3-array
Copyright 2010-2026 Mike Bostock

internmap
Copyright 2021 Mike Bostock

d3-geo
Copyright 2010-2026 Mike Bostock

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.

This license applies to GeographicLib, versions 1.12 and later.

Copyright 2008-2012 Charles Karney

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.  IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

three.js
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

</details>
