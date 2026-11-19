// Contrato do sócio: texto versionado (editável no admin) + aceite eletrônico com cópia integral do texto aceito.
import { createHash } from "crypto";
import { db } from "./db";
import { COMPANY, PARK, brl } from "./park";
import { formatCpf } from "./rules";
import { fmtBrt } from "./time";
import { relation as relL } from "./labels";

export const DEFAULT_CONTRACT_TITLE = "Contrato de Adesão ao Título de Sócio Familiar";

/** Texto padrão (versão inicial). Campos {{assim}} são preenchidos com os dados do titular, do título e do parque. */
export const DEFAULT_CONTRACT = `CONTRATO DE ADESÃO AO TÍTULO DE SÓCIO FAMILIAR
{{razao_social}}

Instrumento particular de adesão celebrado por meio eletrônico, nos termos do art. 107 do Código Civil, do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001 e da Lei nº 14.063/2020, regido pela Lei nº 8.078/1990 (Código de Defesa do Consumidor), pela Lei nº 13.709/2018 (Lei Geral de Proteção de Dados) e, no que couber, pela Lei nº 12.965/2014 (Marco Civil da Internet).

Título {{titulo}} - Contrato versão {{versao}}

QUADRO-RESUMO
Este quadro resume as condições principais para facilitar a leitura. Ele não substitui as cláusulas, que valem integralmente.
Objeto: direito pessoal e intransferível de uso das dependências do Parque, pelo Titular e pelos Beneficiários cadastrados, durante a vigência.
Titular: {{nome}}, CPF {{cpf}}.
Beneficiários cadastrados: {{dependentes}}.
Plano contratado: {{plano}}.
Vigência: 12 (doze) meses, {{vigencia}}.
Renovação: anual, mediante pagamento; não é automática (Cláusula 10).
Arrependimento: 7 (sete) dias. O valor só é devolvido se o Parque não tiver sido usado pelo Titular ou Beneficiários nesse prazo; depois dos 7 dias, em nenhuma hipótese há devolução (Cláusulas 12 e 13).
Pagamento: PIX, boleto ou cartão de crédito; no cartão, a taxa da operadora é paga pelo Titular, informada antes da confirmação (Cláusula 7).
Atraso: multa de 2% e juros de 1% ao mês; acesso suspenso enquanto houver parcela vencida (Cláusula 8).
Acesso: carteirinha digital com QR code, de uso pessoal (Cláusula 5).
Dados pessoais: tratamento descrito na Cláusula 17, com direitos garantidos pela LGPD.
Aceite: eletrônico, na Área do Sócio, com registro de provas (Cláusula 20).

CLÁUSULA 1ª - DAS PARTES
1.1. CONTRATADA: {{razao_social}}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº {{cnpj_parque}}, com sede em {{sede_parque}}, endereço eletrônico {{email_parque}} e WhatsApp {{whatsapp_parque}}, que explora o parque aquático e camping localizado em {{endereco_parque}} (o "Local"), doravante denominada PARQUE.
1.2. CONTRATANTE: {{nome}}, inscrito(a) no CPF sob o nº {{cpf}}, contato {{contato}}, residente e domiciliado(a) em {{endereco}}, doravante denominado(a) TITULAR.
1.3. O Titular declara ser maior de 18 (dezoito) anos, plenamente capaz e que os dados informados no cadastro são verdadeiros, completos e atualizados, comprometendo-se a mantê-los assim.

CLÁUSULA 2ª - DAS DEFINIÇÕES
2.1. Para os fins deste contrato: (a) "Título" é o direito de uso previsto na Cláusula 3ª, identificado pelo código indicado no cabeçalho; (b) "Beneficiários" são o Titular e as pessoas cadastradas conforme a Cláusula 4ª; (c) "Área do Sócio" é o ambiente eletrônico em que o Titular acessa seu cadastro, cobranças, contrato, dependentes, carteirinhas e histórico; (d) "Carteirinha Digital" é a credencial individual, com QR code, de cada Beneficiário; (e) "Temporada" é cada período de 12 (doze) meses de vigência do Título, contado na forma da Cláusula 9ª; (f) "Regulamento" é o conjunto de normas de uso e de convivência do Parque, disponível na portaria e nos canais oficiais; (g) "Atendimento Virtual" é a assistente de atendimento do Parque, que utiliza inteligência artificial (Cláusula 18ª).

CLÁUSULA 3ª - DO OBJETO E DA NATUREZA DO TÍTULO
3.1. Este contrato concede ao Titular e aos Beneficiários o direito pessoal, temporário e intransferível de utilizar as áreas de uso comum do Parque nos dias e horários de funcionamento, durante a vigência, observados este contrato e o Regulamento.
3.2. O Título não constitui quota, ação ou qualquer participação societária no Parque ou em sua mantenedora, não confere direito real, copropriedade, direito a lucros, a voto ou à gestão, e não se confunde com associação civil.
3.3. O Título não garante exclusividade de uso e não afasta o direito do Parque de limitar a lotação por razões de segurança (Cláusula 6ª).
3.4. Não estão incluídos no Título, sendo cobrados à parte conforme tabela vigente: locação de quiosques e churrasqueiras, pedalinhos, salão de festas, camping, alimentação, bebidas e outros serviços opcionais, bem como o ingresso de convidados.

CLÁUSULA 4ª - DOS BENEFICIÁRIOS
4.1. São Beneficiários, além do Titular: (a) cônjuge ou companheiro(a); (b) filhos(as) até 21 (vinte e um) anos de idade, perdendo o acesso pelo Título na data em que completarem 22 (vinte e dois) anos; (c) pai e mãe do Titular; (d) sogro e sogra do Titular.
4.2. Limites do plano familiar: 1 (um) cônjuge ou companheiro(a), 1 (um) pai, 1 (uma) mãe, 2 (dois) sogros(as), e no máximo 12 (doze) Beneficiários além do Titular, incluindo filhos(as).
4.3. A inclusão, a correção e a exclusão de Beneficiários são feitas pelo Titular na Área do Sócio ou pelo Atendimento Virtual, mediante informação de nome completo, data de nascimento e CPF válido de cada um, e produzem efeitos imediatos. O mesmo CPF não pode constar duas vezes no mesmo Título.
4.4. O Titular responde pela veracidade dos dados dos Beneficiários e, perante o Parque, pelos atos dos Beneficiários menores de idade, na condição de pai, mãe ou responsável legal, sem prejuízo da responsabilidade dos demais por seus próprios atos.
4.5. O Titular declara que cientificou os Beneficiários sobre o tratamento de seus dados pessoais, nos termos da Cláusula 17ª.

CLÁUSULA 5ª - DO ACESSO, DA CARTEIRINHA DIGITAL E DA IDENTIFICAÇÃO
5.1. Cada Beneficiário possui Carteirinha Digital individual, pessoal e intransferível, disponível na Área do Sócio, que deve ser apresentada na portaria.
5.2. Para identificação segura, cada Beneficiário deve ter foto cadastrada. A foto pode ser enviada ou trocada pelo Titular, ou pelo próprio Beneficiário por link pessoal, uma vez por Temporada, salvo correção feita pelo Parque.
5.3. Na entrada, o Parque confere a identidade do portador, a vigência do Título, a situação de pagamento e a idade dos filhos, podendo exigir documento oficial com foto. O Parque pode recusar o acesso quando os requisitos não forem atendidos, sem prejuízo do contraditório previsto na Cláusula 14ª.
5.4. É vedado emprestar, ceder, vender ou reproduzir a Carteirinha Digital para uso por terceiros. O uso da credencial por pessoa diversa do titular dela é infração grave.
5.5. As entradas são registradas, com data, hora e identificação do Beneficiário, para fins de segurança, controle de acesso e prova do uso do Título. O histórico fica disponível ao Titular na Área do Sócio.

CLÁUSULA 6ª - DO FUNCIONAMENTO, DOS HORÁRIOS E DA CAPACIDADE
6.1. O Parque já se encontra aberto para visitação, camping e churrasqueiras, e a abertura das piscinas está prevista para {{reabertura}}. Os horários de referência são os divulgados nos canais oficiais (atualmente, de quinta a segunda-feira, com acesso das 08h00 às 18h30 e piscinas das 09h00 às 12h00 e das 14h00 às 18h00), e podem ser ajustados por sazonalidade, manutenção, segurança, condições climáticas ou determinação de autoridade, com divulgação prévia sempre que possível.
6.2. O Parque pode limitar a lotação e suspender temporariamente atrações específicas por razões de segurança, manutenção ou clima, sem que isso configure descumprimento contratual, desde que a oferta geral dos serviços seja mantida.
6.3. Se o Parque permanecer integralmente fechado por mais de 30 (trinta) dias consecutivos, fora do período de sazonalidade informado previamente, a vigência do Título será prorrogada por igual período, sem custo, sem prejuízo dos demais direitos do consumidor.

CLÁUSULA 7ª - DO PREÇO E DAS CONDIÇÕES DE PAGAMENTO
7.1. O Titular pagará o plano escolhido na contratação, descrito no Quadro-Resumo e no Anexo I, composto por entrada e saldo parcelado. A entrada vence em 2 (dois) dias da contratação e a primeira parcela do saldo em 30 (trinta) dias, vencendo as demais mensalmente.
7.2. O pagamento pode ser feito por PIX, boleto bancário ou cartão de crédito, por meio da instituição de pagamento parceira (Asaas), mediante link individual de cada cobrança, disponível na Área do Sócio.
7.3. Pagamento no cartão de crédito: por se tratar de meio de pagamento com custo próprio, aplica-se diferenciação de preço permitida pela Lei nº 13.455/2017. Ao escolher o cartão, o Titular paga, além do valor do plano, a taxa cobrada pela operadora, informada previamente e discriminada na fatura. No cartão, cada parcela é uma cobrança independente, com seu próprio link. PIX e boleto não têm esse acréscimo.
7.4. Os dados do cartão são digitados diretamente no ambiente seguro da instituição de pagamento; o Parque não recebe nem armazena o número do cartão.
7.5. O pagamento é considerado realizado quando confirmado pela instituição de pagamento. A fatura e o histórico de cobranças ficam disponíveis na Área do Sócio.
7.6. O valor do plano contratado não se altera durante a vigência. Alterações de preço para novas adesões ou renovações não afetam planos já contratados.

CLÁUSULA 8ª - DO ATRASO E DA SUSPENSÃO DO ACESSO
8.1. Em caso de atraso, incidem multa moratória de 2% (dois por cento) sobre o valor da parcela, juros de mora de 1% (um por cento) ao mês, calculados pro rata die, e correção monetária pela variação do IPCA, nos limites do art. 52, § 1º, do Código de Defesa do Consumidor.
8.2. Enquanto houver parcela vencida e não paga, o acesso pelo Título fica suspenso, sendo restabelecido após a confirmação do pagamento.
8.3. Persistindo o atraso por mais de 60 (sessenta) dias, o Parque poderá rescindir o contrato, cessando a exigibilidade das parcelas vincendas e permanecendo exigíveis as parcelas vencidas.
8.4. A inclusão do nome do Titular em cadastros de proteção ao crédito somente ocorrerá após comunicação prévia, nos termos do art. 43, § 2º, do Código de Defesa do Consumidor.

CLÁUSULA 9ª - DA VIGÊNCIA
9.1. A vigência é de 12 (doze) meses, contados da data em que for confirmado o pagamento da entrada (ativação do Título). A data de vencimento da vigência é informada na Área do Sócio e neste contrato.
9.2. Enquanto a entrada não for paga, o Título permanece pendente e não confere direito de acesso.

CLÁUSULA 10ª - DA RENOVAÇÃO
10.1. A renovação é anual e depende de pagamento do valor vigente à época. Não há renovação automática nem cobrança sem a escolha do Titular.
10.2. O Parque comunicará o Titular, por e-mail, WhatsApp ou Área do Sócio, com antecedência mínima de 30 (trinta) dias do vencimento, informando o valor e as formas de pagamento. Alterações no valor da renovação serão informadas nessa mesma comunicação.
10.3. A renovação paga antes do vencimento estende a vigência por mais 12 (doze) meses a partir da data de vencimento então vigente, sem perda de dias. A renovação paga após o vencimento vale por 12 (doze) meses a partir do pagamento.
10.4. Vencida a vigência sem renovação, o acesso do Titular e dos Beneficiários fica suspenso até a renovação. A não renovação encerra o contrato sem multa.

CLÁUSULA 11ª - DA INTRANSFERIBILIDADE E DO FALECIMENTO
11.1. O Título é pessoal e intransferível, sendo vedada sua cessão, venda, empréstimo ou sublocação, a título oneroso ou gratuito, salvo autorização expressa e por escrito do Parque.
11.2. Em caso de falecimento do Titular, o cônjuge ou companheiro(a) ou, na falta, herdeiro indicado pela família poderá requerer a sub-rogação no Título, mediante comprovação, mantendo-se a vigência e o plano contratados, sem nova taxa de adesão.

CLÁUSULA 12ª - DO DIREITO DE ARREPENDIMENTO
12.1. Por se tratar de contratação realizada fora do estabelecimento comercial, o Titular pode desistir do contrato no prazo de 7 (sete) dias corridos, contados da contratação (art. 49 do Código de Defesa do Consumidor).
12.2. O pedido é feito pelos canais de atendimento indicados na Cláusula 22ª, sem necessidade de justificativa.
12.3. Exercido o direito no prazo de 7 (sete) dias e desde que o Parque NÃO tenha sido utilizado pelo Titular nem por qualquer Beneficiário nesse período (nenhum acesso registrado na portaria), o Parque devolverá os valores pagos em até 10 (dez) dias úteis, pelo mesmo meio de pagamento utilizado, e o Título será cancelado.
12.4. Havendo qualquer utilização do Parque nos 7 (sete) dias, não haverá devolução de valores, cancelando-se o Título e cessando a exigibilidade das parcelas vincendas.
12.5. Passados os 7 (sete) dias corridos, em nenhuma hipótese haverá devolução dos valores pagos.

CLÁUSULA 13ª - DO CANCELAMENTO POR INICIATIVA DO TITULAR
13.1. Superado o prazo de arrependimento, o Titular pode solicitar o cancelamento a qualquer tempo, pelos canais de atendimento. O acesso cessa na data do pedido.
13.2. Após o pedido, não serão cobradas as parcelas com vencimento posterior, permanecendo devidas as parcelas vencidas até a data do pedido.
13.3. Superado o prazo de 7 (sete) dias da Cláusula 12, em nenhuma hipótese haverá devolução de valores pagos, inclusive pagamentos antecipados, ainda que o Título seja cancelado antes do fim da vigência.

CLÁUSULA 14ª - DA RESCISÃO POR INICIATIVA DO PARQUE E DAS INFRAÇÕES
14.1. O Parque poderá rescindir o contrato ou excluir Beneficiário nas hipóteses de: (a) infração grave, assim entendidas violência, assédio, ameaça, dano doloso ao patrimônio, furto, uso de armas, uso ou porte de substâncias ilícitas, fraude no uso da Carteirinha Digital ou prestação de informação falsa; (b) reincidência em infração leve após advertência; (c) inadimplência na forma da Cláusula 8.3.
14.2. Infrações leves ensejam advertência, registrada e comunicada ao Titular. Em caso de infração grave, o Parque poderá suspender o acesso de imediato, a título cautelar, e comunicará o Titular por escrito, concedendo 5 (cinco) dias corridos para manifestação, após o que decidirá de forma fundamentada.
14.3. Sempre que a infração for de um Beneficiário, o Parque dará preferência à exclusão ou suspensão apenas dele, mantendo o Título dos demais.
14.4. Na rescisão por culpa do Titular ou de Beneficiário, não haverá devolução de valores pagos, cessando a exigibilidade das parcelas vincendas.

CLÁUSULA 15ª - DAS REGRAS DE CONDUTA, SEGURANÇA E SAÚDE
15.1. O Parque é ambiente estritamente familiar. Todos devem tratar funcionários, demais frequentadores e o patrimônio com respeito e urbanidade, observando o Regulamento e a sinalização do Local.
15.2. Crianças devem permanecer sob supervisão direta de pai, mãe ou responsável durante toda a permanência, especialmente em piscinas e atrações aquáticas.
15.3. Nas atividades aquáticas e brinquedos, devem ser respeitadas as orientações dos salva-vidas e da equipe, as restrições de idade, altura e peso e as áreas proibidas. É vedado o uso de objetos de vidro nas áreas molhadas e de som em volume que perturbe os demais.
15.4. O Titular declara que ele e os Beneficiários não possuem restrição de saúde que impeça o uso das atividades e se compromete a informar a equipe sobre qualquer condição especial relevante.
15.5. Em caso de comportamento inadequado, haverá advertência. Na reincidência, o Parque poderá solicitar a retirada imediata da pessoa e, se necessário, acionar a Guarda Civil Municipal ou autoridade competente.
15.6. O Titular responde pelos danos que ele ou os Beneficiários causarem ao Parque ou a terceiros.

CLÁUSULA 16ª - DA RESPONSABILIDADE DO PARQUE
16.1. O Parque responde, nos termos do Código de Defesa do Consumidor, pela segurança e pela adequada prestação dos serviços, mantendo as instalações em condições de uso, equipe de apoio e primeiros socorros.
16.2. Sem prejuízo do item anterior, o Parque não responde por objetos pessoais deixados sem guarda, salvo se comprovada sua culpa, nem por acidentes decorrentes de descumprimento das regras, imprudência do usuário ou fatos de terceiros.
16.3. Em emergência, o Parque prestará os primeiros socorros e acionará os serviços de emergência. Os custos do atendimento externo correm por conta do atendido ou de seu responsável.

CLÁUSULA 17ª - DA PROTEÇÃO DE DADOS PESSOAIS (LGPD)
17.1. Controlador: o Parque é o controlador dos dados pessoais tratados neste contrato. Canal do Titular e do Encarregado pelo tratamento de dados: {{email_parque}}.
17.2. Dados tratados: dados cadastrais e de contato do Titular e dos Beneficiários (nome, CPF, data de nascimento, endereço, telefone, e-mail, parentesco); foto de identificação; situação e identificadores de pagamento (dados de cartão não ficam com o Parque); registros de entrada; histórico de atendimento, incluindo conversas com o Atendimento Virtual e com atendentes; registros técnicos de acesso (endereço IP, data, hora, navegador); e imagens de câmeras de segurança nas áreas comuns.
17.3. Finalidades e bases legais: execução do contrato e de procedimentos preliminares (art. 7º, V, da LGPD) para cadastro, cobrança, emissão de carteirinhas e atendimento; cumprimento de obrigação legal ou regulatória (art. 7º, II) para registros fiscais e contábeis; exercício regular de direitos (art. 7º, VI) para defesa em processos; legítimo interesse (art. 7º, IX) para segurança, prevenção a fraudes e controle de acesso; e consentimento (art. 7º, I) para usos que dependam dele, que pode ser revogado a qualquer tempo.
17.4. Crianças e adolescentes: o tratamento de dados de Beneficiários menores de 18 anos é feito em seu melhor interesse (art. 14 da LGPD). Ao aceitar este contrato, o Titular declara ser pai, mãe ou responsável legal e fornece o consentimento específico e em destaque para o tratamento dos dados e da foto desses menores para as finalidades desta cláusula, podendo revogá-lo.
17.5. Compartilhamento: os dados podem ser compartilhados, na medida necessária, com a instituição de pagamento (Asaas), provedores de hospedagem e infraestrutura, provedores de mensageria (WhatsApp/Meta e plataforma de atendimento), provedor de envio de e-mails, provedor de inteligência artificial do Atendimento Virtual, contadores e assessores, e autoridades, quando exigido por lei. O Parque não vende dados pessoais.
17.6. Transferência internacional: alguns provedores podem armazenar ou processar dados fora do Brasil, observadas as garantias do art. 33 da LGPD.
17.7. Retenção: os dados são mantidos durante a vigência e, depois dela, pelos prazos legais aplicáveis: obrigações fiscais e contábeis (5 anos), defesa em eventual demanda consumerista (5 anos, art. 27 do CDC) e registros de acesso a aplicações (6 meses, art. 15 do Marco Civil da Internet). Findos os prazos, os dados são eliminados ou anonimizados. A foto é eliminada ao término da relação, salvo obrigação legal em contrário.
17.8. Direitos do titular dos dados (art. 18): confirmação do tratamento, acesso, correção, anonimização, bloqueio ou eliminação de dados desnecessários, portabilidade, informação sobre compartilhamento, revogação do consentimento e oposição. O pedido é feito pelo canal da cláusula 17.1 e respondido em até 15 (quinze) dias. O Titular pode, ainda, excluir a conta com anonimização, mantidos apenas os registros financeiros exigidos por lei.
17.9. Segurança: o Parque adota medidas técnicas e administrativas de proteção (controle de acesso, comunicação criptografada, registros de auditoria) e comunicará incidentes relevantes ao Titular e à Autoridade Nacional de Proteção de Dados, na forma do art. 48 da LGPD.
17.10. Imagem: o Parque não utilizará a imagem do Titular ou dos Beneficiários em divulgação comercial sem autorização específica e separada. A foto de identificação é usada exclusivamente para conferência de acesso.

CLÁUSULA 18ª - DO ATENDIMENTO VIRTUAL E DAS COMUNICAÇÕES
18.1. O Parque disponibiliza assistente virtual com inteligência artificial (Pérola), no site e no WhatsApp, que pode orientar e executar, mediante confirmação do próprio usuário, atos como consulta de dados, cadastro de Beneficiários, envio de carteirinhas e geração de faturas.
18.2. As informações do Atendimento Virtual são orientativas e, havendo divergência, prevalecem este contrato e o Regulamento. Decisões como cancelamento, rescisão, reembolso e negociação são sempre humanas.
18.3. O Titular pode solicitar atendimento humano a qualquer momento pelos canais da Cláusula 22ª.
18.4. As conversas são registradas para fins de atendimento, segurança e prova. O Parque jamais solicitará senha, código de verificação ou número de cartão por conversa.
18.5. As comunicações do Parque ao Titular serão feitas por e-mail, WhatsApp e Área do Sócio, nos dados cadastrados, e presumem-se recebidas. O Titular deve manter os dados de contato atualizados.

CLÁUSULA 19ª - DAS ALTERAÇÕES
19.1. Este contrato e o Regulamento podem ser alterados, mediante comunicação com antecedência mínima de 30 (trinta) dias, sem efeito retroativo. Nova versão do contrato exige novo aceite eletrônico.
19.2. Se a alteração for desfavorável e relevante ao Titular, ele poderá rescindir o contrato sem multa, cessando a exigibilidade das parcelas vincendas, sem devolução de valores já pagos.
19.3. Ajustes operacionais de horários, atrações e capacidade não configuram alteração contratual.

CLÁUSULA 20ª - DO ACEITE ELETRÔNICO E DAS PROVAS
20.1. Este contrato é celebrado por meio eletrônico e se aperfeiçoa com o aceite do Titular na Área do Sócio, em janela exibida no primeiro acesso, após sua autenticação (login com conta Google ou código de verificação enviado ao WhatsApp cadastrado), mediante leitura do texto até o final, marcação de ciência e acionamento do botão "Li e aceito".
20.2. As partes reconhecem esse aceite como assinatura eletrônica simples, válida e suficiente para comprovar autoria e integridade, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001 e do art. 4º, I, da Lei nº 14.063/2020.
20.3. No momento do aceite são registrados: identificação do usuário autenticado (nome, CPF, e-mail e telefone), código do Título, versão e código de verificação (hash SHA-256) do texto aceito, cópia integral desse texto, data e hora (horário de Brasília), endereço IP, identificação do navegador e do dispositivo e indicação de leitura até o final.
20.4. Uma cópia em PDF do contrato aceito, com o Termo de Aceite Eletrônico, fica disponível ao Titular a qualquer tempo na Área do Sócio.
20.5. A autenticação é pessoal. O Titular responde pelo sigilo e pelo uso de seu acesso (conta Google e telefone cadastrado).

CLÁUSULA 21ª - DAS DISPOSIÇÕES GERAIS
21.1. Integram este contrato o Quadro-Resumo, o Anexo I e o Regulamento. Em caso de dúvida, as cláusulas serão interpretadas da maneira mais favorável ao consumidor (art. 47 do Código de Defesa do Consumidor).
21.2. A tolerância de uma das partes quanto ao descumprimento de qualquer cláusula não implica renúncia nem novação.
21.3. A nulidade de qualquer cláusula não prejudica a validade das demais.
21.4. O Parque poderá ceder seus créditos e transferir este contrato a sucessor, mantidas as condições contratadas.
21.5. Nenhuma das partes responde por descumprimento decorrente de caso fortuito ou força maior (art. 393 do Código Civil), observado o disposto na Cláusula 6.3.
21.6. Os prazos são contados em dias corridos, salvo disposição em contrário.

CLÁUSULA 22ª - DO ATENDIMENTO E DA SOLUÇÃO DE CONFLITOS
22.1. Canais oficiais: WhatsApp {{whatsapp_parque}} e e-mail {{email_parque}}. O Parque responderá às solicitações em até 5 (cinco) dias úteis.
22.2. As partes tentarão resolver amigavelmente qualquer divergência pelos canais acima em até 10 (dez) dias, sem prejuízo do direito de acesso ao Poder Judiciário e a órgãos de defesa do consumidor.
22.3. Fica eleito o foro da Comarca de Flores da Cunha, Estado do Rio Grande do Sul, ressalvado o direito do Titular de propor a ação no foro de seu domicílio (art. 101, I, do Código de Defesa do Consumidor).

ANEXO I - DADOS DO TÍTULO E DO PLANO
Parque contratado: {{razao_social}}, CNPJ {{cnpj_parque}}.
Local de funcionamento: {{endereco_parque}}.
Código do Título: {{titulo}}.
Titular: {{nome}}, CPF {{cpf}}.
Contato: {{contato}}.
Endereço do Titular: {{endereco}}.
Plano: {{plano}}.
Lote: {{lote}}.
Vigência: {{vigencia}}.
Beneficiários cadastrados: {{dependentes}}.

{{cidade_parque}}, {{data}}.
Aceite eletrônico registrado conforme a Cláusula 20ª; consulte o Termo de Aceite Eletrônico anexo ao PDF deste contrato.`;

export async function activeTemplate() {
  const t = await db.contractTemplate.findFirst({ orderBy: { version: "desc" } });
  if (t) return t;
  return db.contractTemplate.create({ data: { version: 1, title: DEFAULT_CONTRACT_TITLE, body: DEFAULT_CONTRACT, provisional: false } });
}

type Holder = { name: string | null; cpf: string | null; email?: string | null; phone?: string | null; cep: string | null; street: string | null; streetNumber: string | null; complement: string | null; district: string | null; city: string | null; state: string | null; birthDate: Date | null };

export const addressLine = (u: Holder) =>
  [u.street && `${u.street}${u.streetNumber ? `, ${u.streetNumber}` : ""}${u.complement ? ` (${u.complement})` : ""}`, u.district, u.city && `${u.city}${u.state ? `/${u.state}` : ""}`, u.cep && `CEP ${u.cep}`].filter(Boolean).join(", ");

/** Obrigatório para aceitar: identificação do signatário (nome e CPF). O endereço e o nascimento são recomendados, mas não bloqueiam o aceite. */
export function missingForContract(u: Holder): string[] {
  const m: string[] = [];
  if (!u.name || u.name.trim().length < 3) m.push("nome completo");
  if (!u.cpf || u.cpf.replace(/\D/g, "").length < 11) m.push("CPF");
  return m;
}

export const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

type TitleData = { number: number; code?: string | null; lot?: string; installments: number; entryCents: number; installmentCents: number; totalCents?: number; activatedAt?: Date | null; validUntil: Date | null; dependents: { name: string; relation: string }[] };

export function renderContract(body: string, u: Holder, t: TitleData, at = new Date(), version = 1) {
  const phoneDigits = (u.phone ?? "").replace(/\D/g, "");
  const contato = [u.email, phoneDigits ? `WhatsApp ${phoneDigits.replace(/^55/, "").replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3")}` : null].filter(Boolean).join(" / ") || "(contato não informado)";
  const map: Record<string, string> = {
    parque: PARK.name, razao_social: COMPANY.name, cnpj_parque: COMPANY.cnpj, sede_parque: COMPANY.seat, endereco_parque: PARK.address,
    email_parque: COMPANY.email, whatsapp_parque: COMPANY.whatsapp, cidade_parque: PARK.city, reabertura: PARK.openingLabel,
    nome: u.name || "(nome não informado)", cpf: u.cpf ? formatCpf(u.cpf) : "(CPF não informado)", contato, endereco: addressLine(u) || "(endereço não informado)",
    titulo: t.code ?? String(t.number).padStart(3, "0"), versao: String(version),
    plano: `entrada de ${brl(t.entryCents)} + ${t.installments} parcela(s) de ${brl(t.installmentCents)}, totalizando ${brl(t.entryCents + t.installments * t.installmentCents)}`,
    lote: t.lot === "PROMO" ? "promocional (pré-temporada)" : "normal",
    inicio: t.activatedAt ? `de ${fmtBrt(t.activatedAt)}` : "a partir da confirmação do pagamento da entrada",
    validade: t.validUntil ? fmtBrt(t.validUntil) : "12 meses após a ativação",
    vigencia: t.activatedAt && t.validUntil ? `de ${fmtBrt(t.activatedAt)} até ${fmtBrt(t.validUntil)}` : "contados da confirmação do pagamento da entrada, com vencimento 12 meses depois",
    dependentes: t.dependents.length ? t.dependents.map((d) => `${d.name} (${relL[d.relation] ?? d.relation})`).join(", ") : "nenhum cadastrado até o momento",
    data: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "long", year: "numeric" }).format(at),
  };
  return body.replace(/\{\{(\w+)\}\}/g, (_, k) => map[k] ?? `{{${k}}}`);
}
