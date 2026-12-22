import { match } from 'node:assert/strict'
// Read the exact bytes offered to SMTP. No extraction to disk or agent-supplied paths.
import { fromBuffer } from 'yauzl'
import { crc32 } from 'node:zlib'

export async function contents(bytes, workbook = false) {
  const files = []
  let budget = 40 * 1024 * 1024
  const archive = await new Promise((resolve,reject) =>
    fromBuffer(bytes,{lazyEntries:true,strictFileNames:true},(err,zip)=>err?reject(err):resolve(zip)))
  try {
    if (!archive.entryCount || archive.entryCount > 256) throw Error()
    await new Promise((resolve,reject) => {
      archive.on('error',reject)
      archive.on('end',resolve)
      archive.on('entry',entry => {
        const name = entry.fileName
        budget -= entry.uncompressedSize
        if (budget < 0 || entry.isEncrypted() || (!workbook && name.includes('/')) ||
            /[\x00-\x1f\\:\u202a-\u202e\u2066-\u2069]/.test(name) ||
            files.some(f=>f.name===name)) return reject(Error())
        archive.openReadStream(entry,(err,stream)=>{
          if (err) return reject(err)
          const chunks = []
          stream.on('error',reject)
          stream.on('data',b=>chunks.push(b))
          stream.on('end',()=>{
            const data = Buffer.concat(chunks)
            if (data.length!==entry.uncompressedSize || crc32(data)!==entry.crc32) return reject(Error())
            files.push({name,data})
            archive.readEntry()
          })
        })
      })
      archive.readEntry()
    })
    return files
  } finally { archive.close() }
}

export async function reimbursement(value) {
  try {
    const {name,base64} = value
    match(name,/^[^/\\:\x00-\x1f\u202a-\u202e\u2066-\u2069]{1,220}\.zip$/i)
    match(base64,/^[A-Za-z0-9+/]+={0,2}$/)
    const bytes = Buffer.from(base64,'base64')
    if (bytes.length>16*1024*1024 || bytes.toString('base64')!==base64) throw Error()
    const files = await contents(bytes)
    if (!files[0]?.name.toLowerCase().endsWith('.xlsx')) throw Error()
    const book = await contents(files[0].data,true)
    const xml = path=>book.find(f=>f.name===path)?.data.toString('utf8')
    const first = xml('xl/workbook.xml')?.match(/<sheet\s[^>]*\br:id="([^"]+)"/)?.[1]
    const rel = xml('xl/_rels/workbook.xml.rels')?.match(/<Relationship\s[^>]+>/g)
      ?.find(tag=>tag.match(/\bId="([^"]+)"/)?.[1]===first)
    const target = rel?.match(/\bTarget="\/?(?:xl\/)?(worksheets\/sheet\d+\.xml)"/)?.[1]
    const sheet = target && xml('xl/'+target)
    if (!sheet) throw Error()
    return {name,bytes,files,sheet,strings:xml('xl/sharedStrings.xml')}
  } catch { throw Error('invalid_archive') }
}
