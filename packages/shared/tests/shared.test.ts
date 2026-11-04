import { describe, expect, it } from 'vitest'
import {
  CATALOG_SCOPE,
  PRODUCT_TYPES,
  centsSchema,
  cepSchema,
  formatBRL,
  formatCep,
  parseBRLToCents,
  slugify,
} from '../src/index.js'

describe('dinheiro em centavos', () => {
  it('formata centavos em reais', () => {
    expect(formatBRL(18990).replace(/\s/g, ' ')).toBe('R$ 189,90')
    expect(formatBRL(0).replace(/\s/g, ' ')).toBe('R$ 0,00')
  })

  it('rejeita valores fracionários e negativos', () => {
    expect(centsSchema.safeParse(10.5).success).toBe(false)
    expect(centsSchema.safeParse(-1).success).toBe(false)
    expect(() => formatBRL(1.5)).toThrow()
  })

  it('converte texto em centavos sem erro de ponto flutuante', () => {
    expect(parseBRLToCents('189,90')).toBe(18990)
    expect(parseBRLToCents('R$ 1.299,00')).toBe(129900)
    expect(parseBRLToCents('0,1')).toBe(10)
    expect(parseBRLToCents('19.9')).toBe(1990)
    expect(parseBRLToCents('250')).toBe(25000)
  })

  it('rejeita texto monetário inválido', () => {
    for (const bad of ['', 'abc', '1,999', '-10', '1.2.3']) {
      expect(() => parseBRLToCents(bad), bad).toThrow()
    }
  })
})

describe('CEP', () => {
  it('normaliza e formata', () => {
    const cep = cepSchema.parse(' 30130-010 ')
    expect(cep).toBe('30130010')
    expect(formatCep(cep)).toBe('30130-010')
  })

  it('rejeita CEPs inválidos', () => {
    for (const bad of ['1234', '123456789', '00000000', 'abcde-fgh']) {
      expect(cepSchema.safeParse(bad).success, bad).toBe(false)
    }
  })
})

describe('escopo do catálogo', () => {
  it('a primeira versão vende exclusivamente bolsas', () => {
    expect(CATALOG_SCOPE).toBe('bolsas')
    expect(PRODUCT_TYPES).toEqual(['bolsa'])
  })

  it('gera slugs de URL', () => {
    expect(slugify('Bolsa Analú Couro Ecológico')).toBe('bolsa-analu-couro-ecologico')
    expect(slugify('  Bag   Esther!! ')).toBe('bag-esther')
  })
})
