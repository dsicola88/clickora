/**
 * Estado gravado em `conversions.status`.
 *
 * Vendas de teste (ClickBank TEST*, botão «Testar ligação», prefixo `clickora-test-`) ficam com
 * `test_sale`: nunca são `approved`, por isso saem de todos os totais de Relatórios, funil, ROI e
 * saúde de sync que filtram por vendas aprovadas — sem alterar cada consulta.
 */
export type ConversionSourceStatus = "approved" | "pending";
export type ConversionStoredStatus = ConversionSourceStatus | "test_sale";

export function storedConversionStatus(
  status: ConversionSourceStatus,
  isTestSale: boolean,
): ConversionStoredStatus {
  return isTestSale ? "test_sale" : status;
}
