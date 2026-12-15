import { describe, expect, it } from 'vitest'
import { alarmText, cleanLine, errorText, isBanner, parseAlarm, parseError, parseOpt, parseSetting, parseStatus, rejectLine } from './grbl'

describe('rapports d’état', () => {
  it('lit un rapport complet', () => {
    const r = parseStatus('<Run|MPos:12.500,40.000,0.000|FS:1200,800|Bf:14,120>')!
    expect(r.state).toBe('Run')
    expect(r.mpos).toEqual([12.5, 40, 0])
    expect(r.feed).toBe(1200)
    expect(r.spindle).toBe(800)
    expect(r.buffer).toEqual({ planner: 14, rx: 120 })
  })
  it('lit les sous-états et WPos', () => {
    expect(parseStatus('<Hold:0|WPos:1.000,2.000,3.000|F:500>')).toMatchObject({ state: 'Hold', sub: 0, wpos: [1, 2, 3], feed: 500 })
    expect(parseStatus('<Door:2|MPos:0,0,0>')?.sub).toBe(2)
  })
  it('refuse ce qui n’est pas un rapport', () => {
    expect(parseStatus('ok')).toBeNull()
    expect(parseStatus('<Bidule|MPos:0,0,0>')).toBeNull()
    expect(parseStatus('<Idle')).toBeNull()
  })
  it('garde les champs inconnus sans casser', () => {
    expect(parseStatus('<Idle|MPos:0.000,0.000,0.000|FS:0,0|Pn:XY|Ov:100,100,100>')?.state).toBe('Idle')
  })
})

describe('autres réponses', () => {
  it('réglages, erreurs, alarmes, bannière, options', () => {
    expect(parseSetting('$130=400.000')).toEqual(['130', 400])
    expect(parseSetting('$32=1')).toEqual(['32', 1])
    expect(parseSetting('ok')).toBeNull()
    expect(parseError('error:20')).toBe(20)
    expect(parseAlarm('ALARM:3')).toBe(3)
    expect(isBanner("Grbl 1.1h ['$' for help]")).toBe(true)
    expect(parseOpt(['[VER:1.1h.20190825:]', '[OPT:V,15,128]'])).toEqual({ planner: 15, rx: 128 })
  })
  it('messages d’erreur connus et inconnus', () => {
    expect(errorText(20)).toMatch(/non prise en charge/)
    expect(errorText(999)).toMatch(/inconnue/)
    expect(alarmText(2)).toMatch(/course/)
  })
})

describe('protection contre les lignes invalides', () => {
  it('refuse $, temps réel, longueur et caractères de contrôle', () => {
    expect(rejectLine('$100=250')).toMatch(/« \$ »/)
    expect(rejectLine('G1 X10 !')).toMatch(/réservé/)
    expect(rejectLine('G1 X10 ?')).toMatch(/réservé/)
    expect(rejectLine('G1 X' + '1'.repeat(90))).toMatch(/80/)
    expect(rejectLine('G1 X10\x18')).toMatch(/non autorisé/)
    expect(rejectLine('G1 X10 Y10 F1000 S500')).toBeNull()
    expect(rejectLine('G1 X10 (pause ! ici)')).toBeNull()
  })
  it('nettoie commentaires et espaces', () => {
    expect(cleanLine(' G1 X1 (déplacement) ; fin ')).toBe('G1 X1')
    expect(cleanLine('; seulement un commentaire')).toBe('')
  })
})
