# DropRouter for pi

Use [DropRouter](https://droprouter.com) as a model provider in [pi](https://github.com/earendil-works/pi). One key works with GPT, Claude, Gemini, GLM and more.

## Install

Tested with pi 1.12.0.

```bash
pi install git:github.com/JaredStivala/pi-droprouter
```

Start `pi`, run `/login`, choose **DropRouter** and paste a key from [droprouter.com](https://droprouter.com/#api-keys). Then pick a model with `/model`.

You can set `DROPROUTER_API_KEY` instead:

```bash
pi --provider droprouter --model claude-opus-5-6
```

## What it adds

- `/model` lists the live DropRouter models that work with pi's tools. There is no list to keep up to date.
- pi gets each model's context length, thinking levels, image support and price from the same list.
- pi compacts the conversation when DropRouter says it is too long for the model.

## What it costs

DropRouter is a paid service with a prepaid balance. See [live prices](https://droprouter.com/models). New accounts can try any model with $1 of free credit, no card required, while credits last.

pi shows its own cost estimate. The amount charged for each request is in your DropRouter usage page.

## What it sends

- Your messages, tool definitions, tool results and images go to `https://droprouter.com/v1/messages` with your key. pi makes these requests. DropRouter passes each one to a third-party supplier that runs the model. See [privacy](https://droprouter.com/#privacy).
- The extension reads the public model list at `https://droprouter.com/v1/models` when pi starts, without your key.
- It adds no tools, commands or telemetry, reads no files and does not update itself.

## Development

`npm test` needs Node 22.18 or later.

DropRouter makes this extension. It is not affiliated with pi or the companies that make the models.
