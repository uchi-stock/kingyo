import { describe, expect, it } from 'vitest'
import { ValidationError } from './errors.js'

describe('ValidationError', () => {
  it('Errorのサブクラスで、routerが400へ変換できるstatusCodeを持つ', () => {
    const error = new ValidationError('入力が不正です')
    expect(error).toBeInstanceOf(Error)
    expect(error).toBeInstanceOf(ValidationError)
    expect(error.name).toBe('ValidationError')
    expect(error.statusCode).toBe(400)
  })

  it('メッセージをそのまま保持する（routerが応答本文へ載せる）', () => {
    expect(new ValidationError('timeMsは0以上の数値である必要があります').message).toBe(
      'timeMsは0以上の数値である必要があります',
    )
  })

  it('通常のErrorとはinstanceofで区別できる（想定外エラーは握り潰さない前提）', () => {
    expect(new Error('repository unavailable')).not.toBeInstanceOf(ValidationError)
  })
})
