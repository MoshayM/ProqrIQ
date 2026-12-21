const sodium = require('tweetsodium')

const GH_TOKEN = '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'
const REPO     = 'MoshayM/ProqrIQ'
const KEY_ID   = '3380204578043523366'
const KEY_B64  = 'TPXeuw3PKHK8HH25XZbNuWOZ/XsAj7pHGropfxIBpwE='

function encryptSecret(value, publicKeyB64) {
  const key        = Buffer.from(publicKeyB64, 'base64')
  const messageBytes = Buffer.from(value)
  const encBytes   = sodium.seal(messageBytes, key)
  return Buffer.from(encBytes).toString('base64')
}

async function setSecret(name, value) {
  const encrypted = encryptSecret(value, KEY_B64)
  const res = await fetch(`https://api.github.com/repos/${REPO}/actions/secrets/${name}`, {
    method: 'PUT',
    headers: {
      Authorization: `token ${GH_TOKEN}`,
      'Content-Type': 'application/json',
      Accept: 'application/vnd.github.v3+json',
    },
    body: JSON.stringify({ encrypted_value: encrypted, key_id: KEY_ID }),
  })
  const status = res.status
  const text   = await res.text().catch(() => '')
  console.log(`${name}: HTTP ${status}${status === 204 ? ' ✓' : ` — ${text.slice(0, 100)}`}`)
  return status === 204 || status === 201
}

;(async () => {
  const secrets = [
    { name: 'VERCEL_ORG_ID',     value: process.env.V_ORG  || 'team_ivyDs0Tf5yIIe2nrErFEYLag' },
    { name: 'VERCEL_PROJECT_ID', value: process.env.V_PROJ || 'prj_CbnJli0i5gP5Q1NTWMEE8My7HBjI' },
  ]

  const vercelToken = process.env.VERCEL_TOKEN
  if (vercelToken) {
    secrets.push({ name: 'VERCEL_TOKEN', value: vercelToken })
  } else {
    console.log('VERCEL_TOKEN not provided — skipping (set VERCEL_TOKEN env var to add it)')
  }

  for (const s of secrets) {
    await setSecret(s.name, s.value)
  }
})()
