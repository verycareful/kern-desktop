// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { gunzipSync } from "node:zlib";

// A macro project (MS-OVBA) built by kernkraft's test writer, gzipped. Its one module:
//
//   Sub Go()
//       If MsgBox("Add a point?", vbYesNo, "Quiz") = vbYes Then
//           ActivePresentation.Slides(1).Shapes(1).TextFrame.TextRange.Text = "Scored"
//       End If
//   End Sub
const PACKED = [
  "H4sICEnFMmsCA3ZiYS5iaW4A7dxNbtNAAAXg5zTlx8KibCrR1cgLlIoo1Acw0KYFipRSkgiEEAs3HlqL1I5iJwogJBZchBuUQ7BD",
  "giOAxDo3oGE8dkpglbTdtLwvGXlsZfw8npXHo3z7eu37x09LP/CP2yjicHQFF/J9Y6JoC0Ah3z8cjUbjwyM6U0BERERERET/hV/q",
  "GfBwohARERERERHR+VNHpD4JBDYQqm0Xr2eaP1jEvDE+V2HKNnOq3M1//ARrWD3B/MUlGEdrDorHaL+NOh7hoep9Fc1jtF9AwTAm",
  "1j1M266fb30E6p6fpP+Fv9ZcTNMmvfUf8npNjb6PHtqQcI7Z/7kZ+z+vypdTnMOatf+njfnMZz7zmc985jOf+cxnPvPPQv54/X76",
  "DFfM6+ma/4v62TLbJyIiIiIiIqKzbXPdtd+uvLMtcz1q9fZlmLiNduBL59aNBys5y6xFfq8t3WzjWGa17cWx22hFXWmZW96+dO3H",
  "veCNOotlPn8adV/FHa8lX4wbOu5KWRx9q5Y5Mf/w/gCGnnmYy5YG6HUBP4tFfQzpWS9nVSN7c72o/5IgTuBHbXk1+7mB63rCAlkc",
  "nCW9W0OW7uBPgK1Tb45fXp/YcDg0Ph+g0dsR96PSMixTKJsvIWrx7lo0KMFe9X3hiQ6iIEzu2GWB/s4zGW9FZYjsri1DuEIfhGju",
  "yVCdAyKzilYS9OV2VyJWY+MlQYSwokcoRslZrjT2vA5knFabEoPkXleNRgVNOUjqXrgLWUmrwlVZerh82NklbiD01XVapq6o658c",
  "FSIiIiIiIjpvfgO7x/2yAFAAAA==",
].join("");

export const vbaProject = (): Buffer => gunzipSync(Buffer.from(PACKED, "base64"));
