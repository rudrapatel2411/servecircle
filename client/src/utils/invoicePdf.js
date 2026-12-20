function fmtPdfMoney(n) {
  const num = Number(n || 0);
  return `Rs. ${num.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
    numberingSystem: 'latn',
  })}`;
}

function fmtPdfDate(val) {
  if (!val) {
    return new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Generates and downloads a real vector PDF GST Tax Invoice for any normalized
 * ServeCircle customer or B2B invoice document.
 * Dynamically imports jspdf so it adds zero bytes to the initial app bundle.
 */
export async function downloadInvoicePdf(doc) {
  if (!doc) return;

  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const margin = 15;
  const contentW = pageW - margin * 2;

  // Top Header Band
  pdf.setFillColor(11, 30, 79); // ServeCircle Navy
  pdf.rect(0, 0, pageW, 34, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(20);
  pdf.text('ServeCircle', margin, 15);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(219, 234, 254);
  pdf.text('ServeCircle Technologies Pvt. Ltd. | Ahmedabad, Gujarat', margin, 21.5);
  pdf.text(`GSTIN: 24AABCS9123K1Z5  |  SAC: ${doc.sacCode || '998599'}`, margin, 26.5);

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text('TAX INVOICE', pageW - margin, 14, { align: 'right' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(219, 234, 254);
  pdf.text(`No: ${doc.invoiceNumber}`, pageW - margin, 20, { align: 'right' });
  pdf.text(`Date: ${fmtPdfDate(doc.issuedAt)}`, pageW - margin, 25, { align: 'right' });

  // Status Pill
  const statusText = String(doc.statusLabel || (doc.isPaid ? 'PAID' : 'PENDING')).toUpperCase();
  const pillW = 28;
  const pillX = pageW - margin - pillW;
  const pillY = 39;
  if (doc.isPaid) {
    pdf.setFillColor(220, 252, 231);
    pdf.setDrawColor(21, 128, 61);
    pdf.setTextColor(21, 128, 61);
  } else {
    pdf.setFillColor(254, 243, 199);
    pdf.setDrawColor(180, 83, 9);
    pdf.setTextColor(180, 83, 9);
  }
  pdf.roundedRect(pillX, pillY, pillW, 7, 1.5, 1.5, 'FD');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.text(statusText, pillX + pillW / 2, pillY + 4.8, { align: 'center' });

  // Two-column billing & service details
  let y = 42;
  pdf.setTextColor(100, 116, 139);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.text('BILLED TO', margin, y);
  pdf.text('SERVICE & PAYMENT DETAILS', margin + contentW * 0.52, y);

  y += 5;
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text(String(doc.billToName || 'Customer'), margin, y);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(`Reference: ${doc.referenceCode || doc.invoiceNumber}`, margin + contentW * 0.52, y);

  let leftY = y + 5;
  pdf.setTextColor(51, 65, 85);
  pdf.setFontSize(8.5);
  if (doc.billToSub1) {
    const lines = pdf.splitTextToSize(String(doc.billToSub1), contentW * 0.46);
    pdf.text(lines, margin, leftY);
    leftY += lines.length * 4.2;
  }
  if (doc.billToSub2) {
    const lines = pdf.splitTextToSize(String(doc.billToSub2), contentW * 0.46);
    pdf.text(lines, margin, leftY);
    leftY += lines.length * 4.2;
  }
  if (doc.billToGstin) {
    pdf.text(`GSTIN: ${doc.billToGstin}`, margin, leftY);
    leftY += 4.2;
  }

  let rightY = y + 5;
  const provLines = pdf.splitTextToSize(`Provider: ${doc.providerLabel || 'ServeCircle Specialist'}`, contentW * 0.46);
  pdf.text(provLines, margin + contentW * 0.52, rightY);
  rightY += provLines.length * 4.2;
  pdf.text(`Payment Mode: ${doc.paymentMode || 'Online'}`, margin + contentW * 0.52, rightY);
  rightY += 4.2;

  const tableStartY = Math.max(leftY, rightY) + 8;

  // Itemized Table
  const tableRows = (doc.rows || []).map((r, idx) => [
    String(idx + 1),
    String(r.desc || 'Service'),
    String(r.sac || '998599'),
    fmtPdfMoney(r.amount),
  ]);

  autoTable(pdf, {
    startY: tableStartY,
    head: [['#', 'Description', 'SAC', 'Amount']],
    body: tableRows,
    margin: { left: margin, right: margin },
    theme: 'striped',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 8.5,
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
    },
    bodyStyles: {
      textColor: [15, 23, 42],
      fontSize: 9,
      cellPadding: 3.5,
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 22, halign: 'right' },
      3: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
    },
  });

  // Totals Summary Box
  let ty = (pdf.lastAutoTable?.finalY || tableStartY + 20) + 8;
  const labelX = pageW - margin - 76;
  const valX = pageW - margin;

  const drawTotalRow = (label, value, color = [51, 65, 85], bold = false) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(...color);
    pdf.text(label, labelX, ty);
    pdf.text(value, valX, ty, { align: 'right' });
    ty += 5.5;
  };

  drawTotalRow('Taxable Subtotal', fmtPdfMoney(doc.taxableSubtotal));
  if (doc.gstIncludedNote) {
    drawTotalRow('CGST (9% incl. in fee)', fmtPdfMoney(doc.cgst));
    drawTotalRow('SGST (9% incl. in fee)', fmtPdfMoney(doc.sgst));
  } else if (Number(doc.cgst || 0) > 0 || Number(doc.sgst || 0) > 0) {
    drawTotalRow('CGST (9%)', fmtPdfMoney(doc.cgst));
    drawTotalRow('SGST (9%)', fmtPdfMoney(doc.sgst));
  }
  if (Number(doc.discountAmount || 0) > 0) {
    drawTotalRow('Coupon / Plan Discount', `- ${fmtPdfMoney(doc.discountAmount)}`, [21, 128, 61]);
  }
  if (Number(doc.tipAmount || 0) > 0) {
    drawTotalRow('Partner Tip (100% to Worker)', fmtPdfMoney(doc.tipAmount));
  }

  // Grand Total divider + line
  ty += 1;
  pdf.setDrawColor(11, 30, 79);
  pdf.setLineWidth(0.6);
  pdf.line(labelX, ty - 2, valX, ty - 2);
  ty += 3.5;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(11, 30, 79);
  pdf.text('Grand Total', labelX, ty);
  pdf.text(fmtPdfMoney(doc.grandTotal), valX, ty, { align: 'right' });

  // Footer
  const footY = Math.max(ty + 22, 265);
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.3);
  pdf.line(margin, footY, pageW - margin, footY);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text('This is a computer-generated GST tax invoice and does not require a physical signature.', margin, footY + 6);
  pdf.text('Thank you for choosing ServeCircle!  |  support@servecircle.in', margin, footY + 10.5);

  const safeName = String(doc.invoiceNumber || 'Invoice').replace(/[^a-zA-Z0-9_-]/g, '_');
  pdf.save(`ServeCircle-Invoice-${safeName}.pdf`);
}
