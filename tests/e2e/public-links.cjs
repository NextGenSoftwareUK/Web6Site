const comparison = {
  'OpenRouter server tools': 'https://openrouter.ai/tools',
  'OpenRouter workspaces': 'https://openrouter.ai/docs/guides/features/workspaces',
  'OpenRouter retrieval': 'https://openrouter.ai/docs/cookbook/evaluate-and-optimize/rag',
  'Hermes Agent': 'https://github.com/NousResearch/hermes-agent',
  'Hermes scheduler': 'https://hermesagent.com/docs/user-guide/features/cron',
};

const header = {
  'OASIS WEB6': 'https://web6.oasisomniverse.one',
  'Create one free': 'https://oportal.oasisomniverse.one/signup',
};

async function checkPublicPages() {
  const links = Object.entries({ ...header, ...comparison });
  const results = await Promise.allSettled(links.map(async ([label, url]) => {
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
      throw new Error('Expected a public HTML page, received HTTP ' + response.status);
    }
    return label;
  }));

  for (const [index, result] of results.entries()) {
    if (result.status === 'fulfilled') {
      console.log('Public page available - ' + result.value);
      continue;
    }
    console.error(links[index][0] + ' - ' + result.reason.message);
    process.exitCode = 1;
  }
}

if (require.main === module) void checkPublicPages();

module.exports = { comparison, header };
