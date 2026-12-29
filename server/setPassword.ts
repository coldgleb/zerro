import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import { createState, MIN_PASSWORD } from './accounts.ts'
import { writeFile } from './fileStore.ts'

const file = process.env.STATE_FILE ?? '/data/account.json'

let hidden = false
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk)
    done()
  },
})
const reader = createInterface({
  input: process.stdin,
  output,
  terminal: process.stdin.isTTY,
})
const lines = reader[Symbol.asyncIterator]()

async function ask(question: string, secret = false) {
  reader.setPrompt(question)
  reader.prompt()
  hidden = secret
  const line = await lines.next()
  hidden = false
  if (secret) process.stdout.write('\n')
  if (line.done) fail('Ввод прерван, ничего не изменено.')
  return String(line.value)
}

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

const login = (await ask('Логин: ')).trim()
if (!login) fail('Логин не может быть пустым.')
const password = await ask('Пароль: ', true)
if (password.length < MIN_PASSWORD)
  fail(`Нужен пароль не короче ${MIN_PASSWORD} символов.`)
if ((await ask('Пароль ещё раз: ', true)) !== password)
  fail('Пароли не совпали, ничего не изменено.')
reader.close()

writeFile(file, await createState(login, password))
console.log('Готово. Прежние входы завершены, сохранённый токен удалён.')
