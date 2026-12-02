const { z } = require('zod');

const demoAuthSchema = z.object({
  role: z.enum(['Borrower', 'Lender', 'TitleCo', 'Admin']).default('Borrower'),
});

const createLoanSchema = z.object({
  loanId: z.string().trim().regex(/^[A-Za-z0-9_-]{3,40}$/),
  amount: z.coerce.number().min(10000).max(100000000),
  propertyAddress: z.string().trim().min(5).max(200),
});

const statusUpdateSchema = z.object({
  loanId: z.string().trim().min(3).max(40),
  newStatus: z.enum(['Submitted', 'Approved', 'Closing', 'Closed']),
});

const signSchema = z.object({
  loanId: z.string().trim().min(3).max(40),
  signature: z.string().trim().min(4).max(200).optional(),
});

const tamperVerifySchema = z.object({
  docType: z.string().trim().min(2).max(60),
  contentText: z.string().min(1).max(20000),
});

function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    req.body = parsed.data;
    return next();
  };
}

module.exports = {
  demoAuthSchema,
  createLoanSchema,
  statusUpdateSchema,
  signSchema,
  tamperVerifySchema,
  validateBody,
};
