ARG PHP_VERSION=8.3
FROM composer:2 AS composer
FROM php:${PHP_VERSION}-apache
WORKDIR /var/www/html
COPY --from=composer /usr/bin/composer /usr/local/bin/composer
RUN docker-php-ext-install pdo_mysql && a2enmod rewrite
COPY . .
{{install}}
RUN sed -i 's|DocumentRoot /var/www/html|DocumentRoot /var/www/html{{root}}|' /etc/apache2/sites-available/000-default.conf \
    && printf '<Directory /var/www/html{{root}}>\n  AllowOverride All\n  Require all granted\n</Directory>\n' > /etc/apache2/conf-available/app.conf \
    && a2enconf app
{{permissions}}
ENV APP_ENV=production APP_DEBUG=false
EXPOSE 80
